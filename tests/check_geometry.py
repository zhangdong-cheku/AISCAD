"""Verify the two QA prompts by re-rendering generated code in the bundled engine."""
import collections, json, math, os, struct, subprocess, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / 'tests' / 'fixtures'
qa_out = Path(os.environ.get('AISCAD_QA_DIR') or tempfile.mkdtemp(prefix='aiscad-geom-'))
qa_out.mkdir(parents=True, exist_ok=True)
EXE = str(ROOT / 'AISCAD.exe')
def run(source, target):
    proc = subprocess.run([EXE,'--render',str(source),str(target)],
                          creationflags=subprocess.CREATE_NO_WINDOW,timeout=80)
    return proc.returncode
def inspect(path,kind):
    data=path.read_bytes()
    count=struct.unpack_from('<I',data,80)[0]
    assert len(data)==84+50*count and count
    vertices=set()
    edges=collections.Counter()
    volume=0
    for face in struct.iter_unpack('<12fH',data[84:]):
        a,b,c=face[3:6],face[6:9],face[9:12]
        vertices.update((a,b,c))
        for pair in ((a,b),(b,c),(c,a)): edges[tuple(sorted(pair))]+=1
        volume+=sum(a[i]*(b[(i+1)%3]*c[(i+2)%3]-b[(i+2)%3]*c[(i+1)%3]) for i in range(3))/6
    assert set(edges.values())=={2}
    genus=1-(len(vertices)-len(edges)+count)/2
    bounds=[(min(axis),max(axis)) for axis in zip(*vertices)]
    size=[hi-lo for lo,hi in bounds]
    assert genus=={'plate':1,'bracket':5,'washer':1,'plate4':4}[kind],genus
    if kind=='plate':
        assert size==[60,40,5] and all(abs(lo+hi)<.01 for lo,hi in bounds), bounds
        for face in bounds[2]:
            ring=[(x,y) for x,y,z in vertices if abs(z-face)<.001 and abs(math.hypot(x,y)-4)<.001]
            assert len(ring)>=12
        assert abs(abs(volume)-(60*40-math.pi*4**2)*5)<3,volume
    elif kind=='washer':
        assert size==[32,32,3]
        assert all(abs(math.hypot(a,b)-6)<.01 or abs(math.hypot(a,b)-16)<.01 for a,b,_ in vertices)
    elif kind=='plate4':
        assert size==[80,50,4]
        for z in (-2,2):
            for x in (-34,34):
                for y in (-19,19):
                    assert sum(abs(c-z)<.001 and abs(math.hypot(a-x,b-y)-2)<.001 for a,b,c in vertices)>=12
    else:
        assert size[2]>10
        # Four distinct M3 clearance holes have vertices on both horizontal faces.
        radii=1.65
        for z in (0,4):
            points={(round(x,4),round(y,4)) for x,y,h in vertices if abs(h-z)<.001}
            for cx,cy in ((7,10),(7,24),(49,10),(49,24)):
                assert sum(abs(math.hypot(x-cx,y-cy)-radii)<.001 for x,y in points)>=12
        for y in (0,4):
            assert sum(abs(b-y)<.001 and abs(math.hypot(a-28,c-19)-9)<.001 for a,b,c in vertices)>=12
    return dict(sizeMm=size,triangles=count,genus=genus,volumeMm3=round(abs(volume),3),closedEdges=True)

if __name__=='__main__':
    results={}
    for output in sorted([*FIXTURES.glob('final-*.json'), *FIXTURES.glob('extra-*.json')]):
        result=json.loads(output.read_text(encoding='utf8'))
        assert result['ok'] and result['compileVerified']
        source=qa_out / (output.stem + '.scad')
        source.write_text(result['code'],encoding='utf8')
        target=source.with_suffix('.stl')
        assert run(source,target)==0
        results[output.stem]=inspect(target,output.stem.split('-')[-1])
    assert len(results)>=4
    source=FIXTURES/'studio-plate.scad'
    target=qa_out/'studio-plate.stl'
    assert run(source,target)==0
    results[source.stem]=inspect(target,'plate')
    with tempfile.TemporaryDirectory() as temp:
        folder=Path(temp)
        source=folder/'broken.scad'
        source.write_text('cube([2,3;')
        target=folder/'last-good.stl'
        target.write_bytes(b'last-good')
        assert run(source,target)!=0 and target.read_bytes()==b'last-good'
        assert len(list(folder.iterdir()))==2
    print(json.dumps(results,indent=2))
    (qa_out/'geometry.json').write_text(json.dumps(results,indent=2),encoding='utf8')
