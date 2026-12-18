"""AISCAD host load & resilience regression (Zero-HTTP in-process StudioServer).

Covers:
  L0  Zero listening TCP sockets on StudioServer host process
  L1  Render burst: 16 concurrent native renders -> every request ends as ok / busy(503) / cancelled,
      never 500, never hangs; at least one succeeds.
  L2  Control plane stays responsive under load: /api/watchdog/ping and /api/openscad/progress
      answer < 1.5 s while the engine is saturated.
  L3  Queued job cancellation: cancelling a job still waiting for an engine slot returns
      cancelled=true within 3 s.
  L4  Cancel-all drains everything and leaves no orphan openscad processes.

Usage (project root):  python -X utf8 tests/verify_load_resilience.py
"""
import json
import subprocess
import threading
import time

from inproc_host_harness import InProcHostHarness

HEAVY = 'for(i=[0:%d]) translate([i*3,0,0]) sphere(r=2.5, $fn=96);'


def call_json(host: InProcHostHarness, method: str, path: str, body=None):
    payload = json.dumps(body).encode('utf-8') if body is not None else b''
    st, raw, hdrs = host.call(method, path, body=payload)
    try:
        obj = json.loads(raw.decode('utf-8')) if raw else {}
    except ValueError:
        obj = {}
    return st, obj, hdrs


def render(host: InProcHostHarness, job_id: str, n: int, results: dict):
    t0 = time.time()
    try:
        st, obj, hdrs = call_json(host, 'POST', '/api/openscad/render', {
            'code': HEAVY % n, 'jobId': job_id, 'binaryBlob': True, 'extraFiles': [],
        })
        results[job_id] = (st, obj, time.time() - t0, hdrs)
    except Exception as ex:  # noqa: BLE001
        results[job_id] = (-1, {'error': str(ex)}, time.time() - t0, {})


def classify(st, obj):
    if st == 200 and obj.get('ok'):
        return 'ok'
    if st == 503 and obj.get('busy'):
        return 'busy'
    if st == 200 and obj.get('cancelled'):
        return 'cancelled'
    return 'other'


def openscad_procs():
    out = subprocess.run(['tasklist', '/FI', 'IMAGENAME eq openscad.com', '/NH'],
                         capture_output=True, text=True).stdout
    out += subprocess.run(['tasklist', '/FI', 'IMAGENAME eq openscad.exe', '/NH'],
                          capture_output=True, text=True).stdout
    return out.lower().count('openscad.')


def main():
    with InProcHostHarness() as host:
        assert host.count_listening_tcp_ports() == 0, 'Expected 0 listening TCP ports'
        st, status, _ = call_json(host, 'GET', '/api/status')
        assert st == 200 and status.get('engineReady'), f'engine not ready: {st} {status}'

        print('[L1] 16 concurrent renders...')
        results = {}
        threads = []
        for i in range(16):
            t = threading.Thread(target=render, args=(host, f'burst-{i}', 40 + i, results))
            t.start()
            threads.append(t)
            time.sleep(0.03)

        print('[L2] control-plane latency under load...')
        worst = 0.0
        saw_queued = False
        for _ in range(10):
            t0 = time.time()
            st, _, _ = call_json(host, 'POST', '/api/watchdog/ping', {})
            assert st == 200, f'ping failed {st}'
            st, prog, _ = call_json(host, 'POST', '/api/openscad/progress', {'jobId': 'burst-15'})
            assert st == 200, f'progress failed {st}'
            saw_queued = saw_queued or bool(prog.get('queued'))
            worst = max(worst, time.time() - t0)
            time.sleep(0.3)
        print(f'  -> worst ping+progress round trip {worst * 1000:.0f} ms (queued seen: {saw_queued})')
        assert worst < 1.5, f'control plane starved: {worst:.2f}s'

        for t in threads:
            t.join(240)
        assert all(not t.is_alive() for t in threads), 'render request hung'
        kinds = {}
        for jid, (st, obj, dt, hdrs) in results.items():
            k = classify(st, obj)
            kinds[k] = kinds.get(k, 0) + 1
            if k == 'busy':
                assert 'Retry-After' in hdrs, 'busy response missing Retry-After'
            if k == 'other':
                print(f'  !! {jid}: status={st} {str(obj)[:200]}')
        print(f'  -> outcome {kinds}')
        assert kinds.get('other', 0) == 0, 'unexpected render failures under burst'
        assert kinds.get('ok', 0) >= 1, 'no render succeeded'

        print('[L3] cancel a queued job...')
        results = {}
        blockers = [threading.Thread(target=render, args=(host, f'block-{i}', 120, results)) for i in range(3)]
        for b in blockers:
            b.start()
        time.sleep(0.8)
        target = threading.Thread(target=render, args=(host, 'queued-victim', 30, results))
        target.start()
        time.sleep(0.8)
        st, prog, _ = call_json(host, 'POST', '/api/openscad/progress', {'jobId': 'queued-victim'})
        print(f'  -> victim progress before cancel: queued={prog.get("queued")} stage={prog.get("stage")}')
        t0 = time.time()
        call_json(host, 'POST', '/api/openscad/cancel', {'jobId': 'queued-victim'})
        target.join(10)
        assert not target.is_alive(), 'queued job did not stop after cancel'
        st, obj, dt, _ = results['queued-victim']
        print(f'  -> victim finished in {time.time() - t0:.2f}s after cancel: {classify(st, obj)}')
        assert classify(st, obj) in ('cancelled', 'busy') or (st == 200 and obj.get('ok')), obj
        if prog.get('queued'):
            assert classify(st, obj) == 'cancelled', f'queued job not cancelled: {obj}'
            assert time.time() - t0 < 3.0

        print('[L4] cancel-all drains engine...')
        t0 = time.time()
        call_json(host, 'POST', '/api/openscad/cancel', {'jobId': ''})
        for b in blockers:
            b.join(15)
        assert all(not b.is_alive() for b in blockers), 'cancel-all did not drain'
        time.sleep(1.5)
        left = openscad_procs()
        print(f'  -> drained in {time.time() - t0:.2f}s, orphan openscad processes: {left}')
        assert left == 0, 'orphan openscad processes after cancel-all'

        print('ALL ZERO-HTTP LOAD/RESILIENCE CHECKS PASSED')


if __name__ == '__main__':
    main()
