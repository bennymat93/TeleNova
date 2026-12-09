# -*- coding: utf-8 -*-
"""Writes archives.json: small archives made by the real 7-Zip and WinRAR (run once, on a PC that has both).
python src/qa/v10/forms/make_cases.py"""
import base64, hashlib, io, json, os, subprocess, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
Z7, RAR = r'C:\Program Files\7-Zip\7z.exe', r'C:\Program Files\WinRAR\Rar.exe'
film = b'\x1a\x45\xdf\xa3' + b''.join(hashlib.sha256(b'%d' % i).digest() for i in range(220))
JOBS = {
    'zip_stored': [Z7, 'a', '-tzip', '-mx0', 'a.zip'], 'zip_packed': [Z7, 'a', '-tzip', '-mx9', 'a.zip'],
    'zip_locked': [Z7, 'a', '-tzip', '-mx0', '-ptest', 'a.zip'], 'zip_cut': [Z7, 'a', '-tzip', '-mx0', '-v3000b', 'a.zip'],
    '7z_stored': [Z7, 'a', '-mx0', 'a.7z'], '7z_list_packed': [Z7, 'a', '-m0=copy', '-mhc=on', 'a.7z'], '7z_packed': [Z7, 'a', '-mx9', 'a.7z'],
    '7z_locked': [Z7, 'a', '-mx0', '-ptest', '-mhe=on', 'a.7z'], '7z_cut': [Z7, 'a', '-mx0', '-v3000b', 'a.7z'],
    'rar5_stored': [RAR, 'a', '-ma5', '-m0', 'a.rar'], 'rar5_packed': [RAR, 'a', '-ma5', '-m5', 'a.rar'],
    'rar5_locked': [RAR, 'a', '-ma5', '-m0', '-hptest', 'a.rar'], 'rar5_cut': [RAR, 'a', '-ma5', '-m0', '-v3000b', 'a.rar'],
}
out = {'sha': hashlib.sha256(film).hexdigest(), 'sets': {}}
for name, cmd in JOBS.items():
    with tempfile.TemporaryDirectory() as d:
        packed = 'packed' in name and 'list' not in name
        files = {'Quorvex.Nights.2020.1080p.mkv': film + (b'\0' * 9000 if packed else b'')}
        for i in range(25):
            files['notes %02d.txt' % i] = b'plain text %d' % i
        for n, b in files.items():
            with open(os.path.join(d, n), 'wb') as f:
                f.write(b)
        r = subprocess.run(cmd + sorted(files), cwd=d, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        vols = sorted(n for n in os.listdir(d) if n.startswith('a.') and n not in files)
        if not vols:
            print('NOT MADE', name, r.stdout[-200:])
            continue
        out['sets'][name] = [base64.b64encode(open(os.path.join(d, v), 'rb').read()).decode() for v in vols]
        print(name, vols)
with io.open(os.path.join(HERE, 'archives.json'), 'w', encoding='utf-8', newline='\n') as f:
    f.write(json.dumps(out, indent=0))
