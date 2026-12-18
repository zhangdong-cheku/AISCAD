"""Smoke test for AISCAD.exe CLI flags: --version, --selftest, --selftest-webview."""
import os
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VERSION = (ROOT / 'VERSION').read_text(encoding='utf-8').strip()
EXE = str(ROOT / 'AISCAD.exe')
QA_DIR = Path(os.environ.get('AISCAD_QA_DIR') or tempfile.mkdtemp(prefix='aiscad-smoke-cli-'))
QA_DIR.mkdir(parents=True, exist_ok=True)

ver = subprocess.run([EXE, '--version'], capture_output=True, text=True, encoding='utf-8', timeout=20)
assert ver.returncode == 0 and f'AISCAD  {VERSION}' in ver.stdout, ver.stdout + ver.stderr

png = QA_DIR / 'smoke_selftest.png'
st = subprocess.run([EXE, '--selftest', str(png)], capture_output=True, text=True, encoding='utf-8', timeout=60)
assert st.returncode == 0 and f'OK product=AISCAD version={VERSION}' in st.stdout and png.exists(), st.stdout + st.stderr

wv = subprocess.run([EXE, '--selftest-webview'], capture_output=True, text=True, encoding='utf-8', timeout=60)
assert wv.returncode == 0 and 'OK transport=inproc-webview2' in wv.stdout, wv.stdout + wv.stderr
print('PASS smoke_cli:', wv.stdout.strip())
