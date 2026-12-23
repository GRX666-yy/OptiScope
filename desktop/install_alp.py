"""Install only the verified ALP-AWB3 module from an official Windows ZIP."""
from pathlib import Path
import sys
import hashlib
import tempfile
import urllib.request
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from alp_adapter import MODULE, SHA256

URL = 'https://github.com/GRX666-yy/OptiScope/releases/download/v1.6.0/OptiScope-Windows-x64.zip'


def install(archive):
    with ZipFile(archive) as z:
        entry = z.getinfo('OptiScope/app/'+MODULE)
        if entry.file_size > 4_000_000:
            raise ValueError('Unexpected module size')
        data = z.read(entry)
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise ValueError('ALP-AWB3 checksum mismatch')
    with tempfile.NamedTemporaryFile(dir=ROOT,delete=False) as tmp:
        tmp.write(data)
    Path(tmp.name).replace(ROOT/MODULE)
    print('Verified ALP-AWB3 for OptiScope, Windows x64 / CPython 3.14')


if __name__ == '__main__':
    if len(sys.argv)==2:
        install(sys.argv[1])
    else:
        with tempfile.TemporaryFile() as archive, urllib.request.urlopen(URL,timeout=60) as response:
            while chunk:=response.read(1024**2):
                if archive.tell()+len(chunk)>150_000_000:
                    raise ValueError('Unexpected archive size')
                archive.write(chunk)
            install(archive)
