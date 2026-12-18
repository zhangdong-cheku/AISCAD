"""Zero-HTTP in-process StudioServer test harness over Windows Named Pipes.

Loads `AISCAD.exe`'s `OpenScadGreen.StudioServer` directly in memory (verifying 0 listening
TCP ports) and exposes:
  - `harness.call(method, path, body=b'', origin='https://aiscad.local', declared_length=-1)`
  - `harness.attach_playwright(page)` to mount `https://aiscad.local/*` and `https://api.aiscad.local/*`
"""
import ctypes
import json
import struct
import subprocess
import time
import urllib.parse
import uuid
from pathlib import Path
from subprocess import Popen, PIPE, CREATE_NO_WINDOW

ROOT = Path(__file__).resolve().parents[1]
APP_URL = 'https://aiscad.local/index.html'
APP_ORIGIN = 'https://aiscad.local'
API_ORIGIN = 'https://api.aiscad.local'

_KERNEL32 = ctypes.windll.kernel32
_ERROR_PIPE_BUSY = 231


def _parse_extra_headers(extra: str) -> dict:
    hdrs = {}
    if not extra:
        return hdrs
    for line in extra.splitlines():
        if ':' in line:
            k, v = line.split(':', 1)
            hdrs[k.strip()] = v.strip()
    return hdrs


class InProcHostHarness:
    def __init__(self, initial_file: str = '', exe_name: str = 'AISCAD.exe'):
        self.initial_file = initial_file
        self.exe_path = ROOT / exe_name
        self.pipe_name = f'aiscad-inproc-{uuid.uuid4().hex}'
        self.pipe_path = rf'\\.\pipe\{self.pipe_name}'
        self.proc = None

    def __enter__(self):
        init_escaped = self.initial_file.replace("'", "''")
        exe_escaped = str(self.exe_path).replace("'", "''")
        dist_escaped = str((ROOT / 'studio' / 'dist').resolve()).replace("'", "''")
        ps_script = f"""
$ErrorActionPreference = 'Stop'
$asm = [Reflection.Assembly]::LoadFrom('{exe_escaped}')
$code = @"
using System;
using System.IO;
using System.IO.Pipes;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

public static class InProcPipeBridge {{
    private static volatile bool _stop;
    public static void Start(object server, MethodInfo dispatch, string pipeName) {{
        for (int i = 0; i < 8; i++) SpawnAccept(server, dispatch, pipeName);
    }}
    public static void Stop() {{ _stop = true; }}
    private static void SpawnAccept(object server, MethodInfo dispatch, string pipeName) {{
        if (_stop) return;
        NamedPipeServerStream pipe = new NamedPipeServerStream(
            pipeName, PipeDirection.InOut, NamedPipeServerStream.MaxAllowedServerInstances,
            PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
        pipe.BeginWaitForConnection(ar => {{
            try {{ pipe.EndWaitForConnection(ar); }}
            catch {{ try {{ pipe.Dispose(); }} catch {{}} return; }}
            if (!_stop) SpawnAccept(server, dispatch, pipeName);
            ThreadPool.QueueUserWorkItem(_ => HandleClient(pipe, server, dispatch));
        }}, null);
    }}
    private static byte[] ReadExact(Stream s, int n) {{
        byte[] buf = new byte[n];
        int off = 0;
        while (off < n) {{
            int r = s.Read(buf, off, n - off);
            if (r <= 0) throw new EndOfStreamException();
            off += r;
        }}
        return buf;
    }}
    private static void HandleClient(NamedPipeServerStream pipe, object server, MethodInfo dispatch) {{
        using (pipe) {{
            try {{
                int metaLen = BitConverter.ToInt32(ReadExact(pipe, 4), 0);
                string metaJson = Encoding.UTF8.GetString(ReadExact(pipe, metaLen));
                int bodyLen = BitConverter.ToInt32(ReadExact(pipe, 4), 0);
                byte[] body = bodyLen > 0 ? ReadExact(pipe, bodyLen) : new byte[0];

                JavaScriptSerializer js = new JavaScriptSerializer {{ MaxJsonLength = 64 * 1024 * 1024 }};
                var meta = js.DeserializeObject(metaJson) as System.Collections.Generic.Dictionary<string, object>;
                string method = Convert.ToString(meta["method"]);
                string path = Convert.ToString(meta["path"]);
                string origin = meta.ContainsKey("origin") && meta["origin"] != null ? Convert.ToString(meta["origin"]) : "";
                long declared = meta.ContainsKey("declaredLength") ? Convert.ToInt64(meta["declaredLength"]) : -1L;

                object resp = dispatch.Invoke(server, new object[] {{ method, path, origin, body, declared }});
                Type rt = resp.GetType();
                int status = (int)rt.GetField("StatusCode").GetValue(resp);
                string ct = (string)rt.GetField("ContentType").GetValue(resp) ?? "application/octet-stream";
                string extra = (string)rt.GetField("ExtraHeaders").GetValue(resp) ?? "";
                string fp = (string)rt.GetField("FilePath").GetValue(resp) ?? "";
                byte[] outBytes = (byte[])rt.GetField("BodyBytes").GetValue(resp) ?? new byte[0];

                string outMeta = js.Serialize(new System.Collections.Generic.Dictionary<string, object> {{
                    {{ "status", status }},
                    {{ "contentType", ct }},
                    {{ "extraHeaders", extra }},
                    {{ "filePath", fp }}
                }});
                byte[] outMetaBytes = Encoding.UTF8.GetBytes(outMeta);
                pipe.Write(BitConverter.GetBytes(outMetaBytes.Length), 0, 4);
                pipe.Write(outMetaBytes, 0, outMetaBytes.Length);
                pipe.Write(BitConverter.GetBytes(outBytes.Length), 0, 4);
                if (outBytes.Length > 0) pipe.Write(outBytes, 0, outBytes.Length);
                pipe.Flush();
            }} catch {{}}
        }}
    }}
}}
"@
Add-Type -TypeDefinition $code -ReferencedAssemblies 'System.Core.dll','System.Web.Extensions.dll'
$st = $asm.GetType('OpenScadGreen.StudioServer', $true)
$dm = $st.GetMethod('Dispatch')
$srv = [Activator]::CreateInstance($st, @('{dist_escaped}', '{init_escaped}', $null, $null, $null, $null, $null))
try {{
    [InProcPipeBridge]::Start($srv, $dm, '{self.pipe_name}')
    [Console]::Out.WriteLine($PID.ToString() + '|' + $srv.Url)
    [Console]::Out.Flush()
    [Console]::In.ReadLine() | Out-Null
}} finally {{
    [InProcPipeBridge]::Stop()
    $srv.Dispose()
}}
"""
        self.proc = Popen(
            ['powershell', '-NoProfile', '-Command', ps_script],
            cwd=str(ROOT),
            stdin=PIPE,
            stdout=PIPE,
            creationflags=CREATE_NO_WINDOW,
        )
        line = self.proc.stdout.readline().decode('utf-8').strip()
        assert '|' in line, f'In-proc host harness failed to start: {line}'
        pid_str, self.url = line.split('|', 1)
        self.host_pid = int(pid_str)
        return self

    def __exit__(self, exc_type, exc, tb):
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.stdin.write(b'\n')
                self.proc.stdin.flush()
                self.proc.wait(timeout=8)
            except Exception:  # noqa: BLE001
                self.proc.kill()

    def count_listening_tcp_ports(self) -> int:
        out = subprocess.run(
            ['netstat', '-ano', '-p', 'TCP'],
            capture_output=True,
            text=True,
            timeout=10,
        ).stdout
        count = 0
        for line in out.splitlines():
            parts = line.split()
            if len(parts) >= 5 and parts[3].upper() == 'LISTENING' and parts[4] == str(self.host_pid):
                count += 1
        return count

    def call(
        self,
        method: str,
        path: str,
        body: bytes = b'',
        origin: str = APP_ORIGIN,
        declared_length: int = -1,
    ):
        if isinstance(body, str):
            body = body.encode('utf-8')
        meta_bytes = json.dumps({
            'method': method,
            'path': path,
            'origin': origin,
            'declaredLength': declared_length,
        }).encode('utf-8')

        f = None
        for _ in range(40):
            try:
                f = open(self.pipe_path, 'r+b', buffering=0)
                break
            except OSError as ex:
                if getattr(ex, 'winerror', 0) == _ERROR_PIPE_BUSY:
                    _KERNEL32.WaitNamedPipeW(self.pipe_path, 500)
                else:
                    time.sleep(0.02)
        if f is None:
            f = open(self.pipe_path, 'r+b', buffering=0)

        with f:
            f.write(struct.pack('<i', len(meta_bytes)) + meta_bytes + struct.pack('<i', len(body)) + body)
            resp_meta_len = struct.unpack('<i', self._read_exact(f, 4))[0]
            resp_meta = json.loads(self._read_exact(f, resp_meta_len).decode('utf-8'))
            resp_body_len = struct.unpack('<i', self._read_exact(f, 4))[0]
            resp_body = self._read_exact(f, resp_body_len) if resp_body_len > 0 else b''

        file_path = resp_meta.get('filePath') or ''
        if file_path and Path(file_path).exists():
            resp_body = Path(file_path).read_bytes()

        headers = {
            'Content-Type': resp_meta.get('contentType') or 'application/octet-stream',
            'Cache-Control': 'no-store',
        }
        headers.update(_parse_extra_headers(resp_meta.get('extraHeaders') or ''))
        return int(resp_meta['status']), resp_body, headers

    @staticmethod
    def _read_exact(stream, n: int) -> bytes:
        chunks = []
        rem = n
        while rem > 0:
            chunk = stream.read(rem)
            if not chunk:
                raise EOFError('Unexpected pipe EOF')
            chunks.append(chunk)
            rem -= len(chunk)
        return b''.join(chunks)

    def attach_playwright(self, page):
        """Mounts https://aiscad.local/* and https://api.aiscad.local/* onto StudioServer in-process."""
        def handle_virtual_request(route):
            req = route.request
            parsed = urllib.parse.urlparse(req.url)
            method = req.method.upper()
            if method == 'OPTIONS':
                route.fulfill(
                    status=204,
                    headers={
                        'Access-Control-Allow-Origin': APP_ORIGIN,
                        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
                        'Access-Control-Allow-Headers': '*',
                        'Access-Control-Max-Age': '86400',
                    },
                )
                return

            path = parsed.path or '/'
            if parsed.query:
                path = f'{path}?{parsed.query}'
            raw_body = req.post_data_buffer or b''
            status, body_bytes, hdrs = self.call(method, path, body=raw_body, origin=APP_ORIGIN)
            hdrs['Access-Control-Allow-Origin'] = APP_ORIGIN
            hdrs['Access-Control-Expose-Headers'] = 'Retry-After, X-AISCAD-Meta, X-AISCAD-Path, X-AISCAD-FileName'
            route.fulfill(status=status, headers=hdrs, body=body_bytes)

        page.route(f'{APP_ORIGIN}/**', handle_virtual_request)
        page.route(f'{API_ORIGIN}/**', handle_virtual_request)
