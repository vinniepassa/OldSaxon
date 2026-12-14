import pymupdf as fitz, subprocess, os, sys
from concurrent.futures import ThreadPoolExecutor
d = fitz.open('/mnt/user-data/uploads/A_CONCISE_OLD_SAXON_DICTIONARY_ocr.pdf')
pages = list(range(47, 531)) + list(range(545, 595))
os.makedirs('/home/claude/tief/imgs', exist_ok=True)
for i in pages:  # extract sequentially (PyMuPDF is not thread-safe)
    p = f'/home/claude/tief/imgs/{i:03d}.png'
    if not os.path.exists(p):
        open(p, 'wb').write(d.extract_image(d[i].get_images()[0][0])['image'])
print('images extracted', flush=True)
def job(i):
    out = f'/home/claude/tief/ocr2/p{i:03d}'
    if os.path.exists(out + '.txt'):
        return
    img = f'/home/claude/tief/imgs/{i:03d}.png'
    subprocess.run(['tesseract', img, out, '--tessdata-dir', '/home/claude/tessdata', '-l', 'Latin', '--psm', '3', 'txt', 'tsv'],
                   stderr=subprocess.DEVNULL, env=dict(os.environ, OMP_THREAD_LIMIT='1'))
with ThreadPoolExecutor(2) as ex:
    for _ in ex.map(job, pages):
        pass
print('done')
