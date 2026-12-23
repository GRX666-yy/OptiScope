"""Tests for release identity, integrity, and staging boundaries."""
import hashlib
import io
from pathlib import Path
import stat
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile, ZipInfo
import upgrade


class UpdatePackage(unittest.TestCase):
    def setUp(self):
        self.target='99.1.0'
        self.row=dict(name=upgrade.FILE, state='uploaded', size=5,
                      digest='sha256:'+hashlib.sha256(b'valid').hexdigest(),
                      browser_download_url=upgrade.BASE+'v'+self.target+'/'+upgrade.FILE)
        self.meta=dict(tag_name='v'+self.target,draft=False,prerelease=False,assets=[self.row])

    def test_identity(self):
        url,n,digest=upgrade.asset(self.meta,self.target)
        self.assertEqual((url,n,digest),(self.row['browser_download_url'],5,self.row['digest'][7:]))
        for bad in [dict(tag_name='v1.0.0'),dict(draft=True),dict(prerelease=True),
                    dict(assets=[]),dict(assets=[self.row]*2)]:
            self.assertRaises(ValueError,upgrade.asset,{**self.meta,**bad},self.target)
        for bad in [dict(name='wrong.zip'),dict(state='open'),dict(size=0),dict(size=2**32),
                    dict(browser_download_url='https://example.com/other.zip'),dict(digest=None)]:
            self.assertRaises(ValueError,upgrade.asset,{**self.meta,'assets':[{**self.row,**bad}]},self.target)
        for v in ['0.9.0',upgrade.VERSION,'v99.1.0']:
            self.assertRaises(ValueError,upgrade.asset,{**self.meta,'tag_name':'v'+v},v)

    def test_download(self):
        with patch('urllib.request.build_opener') as opener,patch('upgrade.report'):
            stream=opener.return_value.open.return_value.__enter__.return_value
            stream.status=200
            stream.geturl.return_value='https://release-assets.githubusercontent.com/valid'
            for content in [b'valid',b'other',b'longer',b'part']:
                stream.read.side_effect=[content,b'']
                out=io.BytesIO()
                if content==b'valid':
                    upgrade.download(out,upgrade.asset(self.meta,self.target))
                    self.assertEqual(out.getvalue(),content)
                else:
                    self.assertRaises(ValueError,upgrade.download,out,upgrade.asset(self.meta,self.target))
        for url in ('http://github.com/a','https://github.com.example.org/b','https://example.com@github.com/c'):
            self.assertFalse(upgrade.trusted(url))

    def test_unsafe_names(self):
        for name in ('../x','OptiScope/../x','OptiScope/C:/x','OptiScope/a\\b',
                     'OptiScope//x','OptiScope/a:b','OptiScope/a.','OptiScope/./file'):
            self.assertRaises(ValueError,upgrade.relative,ZipInfo(name))
        link=ZipInfo('OptiScope/a')
        link.external_attr=stat.S_IFLNK<<16
        self.assertRaises(ValueError,upgrade.relative,link)

    def test_bad_package_keeps_existing_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            home=Path(tmp).resolve()
            user=home/'settings.json'
            user.write_bytes(b'my settings')
            for bad in ('OptiScope/../settings.json','OptiScope/APP/APP.PY','OptiScope/python-path.txt'):
                archive=io.BytesIO()
                with ZipFile(archive,'w') as z:
                    for n in upgrade.REQUIRED:
                        z.writestr('OptiScope/'+n,b'example')
                    z.writestr(bad,b'bad')
                self.assertRaises(ValueError,upgrade.unpack,archive,home/'new')
                self.assertFalse((home/'new').exists())
                self.assertEqual(user.read_bytes(),b'my settings')
