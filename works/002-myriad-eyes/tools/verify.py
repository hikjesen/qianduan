"""Headless browser checks. Use --video to verify the source, --proofs to export samples."""
import argparse
import base64
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"


def read_canvas(page):
    """Set the actual scrubber and read back 100 two-colour browser frames."""
    data = []
    for start in range(0, 100, 10):
        s = page.evaluate("""(start) => {
            let c = document.querySelector('canvas');
            const ctx=c.getContext('2d'), slider=document.querySelector('#scrub');
            if(c.width!==720 || c.height!==1280) throw Error('not native size');
            const bytes = new Uint8Array(10*720*1280/8);
            for(let f=0;f<10;f++){
              slider.value=start+f;
              slider.dispatchEvent(new Event('input'));
              const rgb=ctx.getImageData(0,0,720,1280).data;
              const offset=f*720*1280/8;
              for(let i=0;i<720*1280;++i) {
                if(rgb[4*i]<128) bytes[offset+(i>>3)] |= 128 >> (i&7);
              }
            }
            let s='';
            for(let i=0;i<bytes.length;i+=8192)
              s+=String.fromCharCode(...bytes.subarray(i,i+8192));
            return btoa(s);
        }""", start)
        data.append(base64.b64decode(s))
    packed = np.frombuffer(b''.join(data), np.uint8)
    return np.unpackbits(packed).reshape(100, 1280, 720)


def proofs(original, study):
    DOCS.mkdir(exist_ok=True)
    navy = np.array([21, 54, 121], dtype=np.uint8)
    paper = np.full(3, 255, np.uint8)
    ink = np.zeros(3, np.uint8)
    grey = np.full(3, 239, np.uint8)
    blue = np.stack([paper, navy])
    black = np.stack([paper, ink])
    Image.fromarray(blue[study[0]]).resize((360, 640), Image.Resampling.LANCZOS).save(
        DOCS / 'valley.webp', lossless=True)
    pair = np.empty((1280, 1464, 3), np.uint8)
    pair[:] = grey
    # Play one loop at the recorded cadence, then two more at the same speed.
    ff = subprocess.Popen([
        'ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
        '-s', '1464x1280', '-r', '50', '-i', 'pipe:0', '-an', '-vf', 'scale=732:640:flags=lanczos', '-c:v', 'libx264',
        '-threads', '6', '-preset', 'fast', '-crf', '14', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart', str(DOCS / 'two-prints.mp4')
    ], stdin=subprocess.PIPE)
    try:
        for i in range(300):
            pair[:, :720] = black[original[i%100]]
            pair[:, 744:] = blue[study[i%100]]
            ff.stdin.write(pair)
    finally:
        ff.stdin.close()
    assert ff.wait() == 0


def check(page, url, args):
    def go(query):
        page.goto(url + query, wait_until='networkidle')
        page.wait_for_function("!window.MyriadPlates && document.querySelector('#status').textContent === ''",
                               timeout=7000)

    page.set_viewport_size(dict(width=720, height=1280))
    go('?frame=0&focus')
    assert page.locator('#frame').text_content() == '001'
    if args.video or args.proofs:
        original = read_canvas(page)
        if args.video:
            raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', args.video,
                                           '-pix_fmt', 'gray', '-f', 'rawvideo',
                                           '-fps_mode', 'passthrough', 'pipe:1'])
            ref = np.frombuffer(raw, np.uint8).reshape(100,1280,720) < 128
            errors = (original != ref).sum(axis=(1, 2))
            print(f'Native 1-bit differences: {errors.sum()} / {ref.size}. Worst frame: {errors.max()}')
            assert errors.max() == 0
        if args.proofs:
            go('?study&frame=0&focus')
            study = read_canvas(page)
            print('Study loop seam and mean change:',
                  np.mean(study[-1]!=study[0]), np.mean(study[1:]!=study[:-1]))
            proofs(original, study)
    page.set_viewport_size(dict(width=1440, height=900))
    go('?frame=0')
    if args.proofs:
        page.screenshot(path=DOCS / 'desktop.png')
    page.keyboard.press('ArrowLeft')
    assert page.locator('#frame').text_content() == '100'
    page.keyboard.press('ArrowRight')
    assert page.locator('#frame').text_content() == '001'
    page.click('#toggle')
    page.wait_for_function("Number(document.querySelector('#frame').textContent)>5")
    page.click('#toggle')
    page.click('#speed')
    assert page.inner_text('#speed') == '0.5×'
    page.click('[data-layer="2"]', modifiers=['Shift'])
    assert page.locator('.layers [aria-pressed=true]').count() == 1
    page.click('#reset')
    assert page.locator('.layers [aria-pressed=true]').count() == 4
    page.click('[data-ink="#b23420"]')
    with page.expect_download() as result:
        page.click('.end button')
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / 'proof.png'
        result.value.save_as(path)
        with Image.open(path) as img:
            assert img.size == (720, 1280)
            assert {pix[:3] for _, pix in img.getcolors()} == {(178,52,32), (255,255,255)}
    page.click('#mode')
    page.set_input_files('#photo', ROOT / 'assets' / 'figure.webp')
    page.wait_for_function("document.querySelector('#status').textContent.includes('已在本地')")
    page.click('#pitch')
    assert page.inner_text('#pitch b') == '2 px'
    page.locator('#light').fill('8')
    assert page.inner_text('output') == '+8'
    pos = page.locator('canvas').bounding_box()
    page.mouse.move(pos['x']+70,pos['y']+50)
    page.mouse.down()
    page.mouse.move(pos['x']+95,pos['y']+172,steps=5)
    page.mouse.up()
    page.click('#sample')
    page.click('#mode')
    assert page.locator('.inks [aria-pressed=true]').get_attribute('data-ink') == '#b23420'
    page.click('#focus')
    assert not page.is_visible('footer')
    page.keyboard.press('Escape')
    assert page.is_visible('footer')

    page.emulate_media(reduced_motion='reduce')
    go('')
    assert page.locator('#toggle').get_attribute('aria-label') == '播放'
    for w,h in [(320,568),(390,844),(844,390),(820,1180),(1024,768),(1280,720)]:
        page.set_viewport_size(dict(width=w,height=h))
        if page.is_visible('#tools'):
            page.click('#tools')
            page.wait_for_timeout(95)
            box = page.locator('#panel').bounding_box()
            art = page.locator('.art').bounding_box()
            assert art['y']+art['height'] <= box['y']+1 or art['x']+art['width'] <= box['x']+1
            page.click('#done')
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert page.evaluate("document.querySelector('.art').getBoundingClientRect().bottom<=innerHeight")
    print('Controls, reduced motion, responsive layouts, local image and PNG: OK')
    page.goto(url.replace('index.html','notes.html'),wait_until='networkidle')
    page.click('[data-image=movement]')
    page.locator('#level').fill('4')
    page.locator('#phase').fill('100')
    assert page.inner_text('output[for=level]') == '4 / 8'
    assert page.inner_text('output[for=phase]') == '1.00'
    page.wait_for_function("Array.from(document.images).every(i=>i.naturalWidth>0)", timeout=4000)
    for w in [320, 390, 768, 1440]:
        page.set_viewport_size(dict(width=w,height=820))
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    print('Notes and interactive diagrams: OK')
    page.goto(url.replace('index.html','starter.html'),wait_until='networkidle')
    canvas = page.locator('canvas')
    paused = canvas.screenshot()
    assert paused == canvas.screenshot()
    canvas.click()
    page.wait_for_timeout(165)
    assert paused != canvas.screenshot()
    assert page.evaluate("typeof window.MyriadPlates === 'undefined'")
    print('Standalone print: OK')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--video',type=Path)
    parser.add_argument('--proofs', action='store_true')
    parser.add_argument('--url',default=(ROOT/'index.html').as_uri())
    parser.add_argument('--channel',default='chrome')
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, channel=args.channel)
        try:
            page = browser.new_page()
            page.set_default_timeout(5000)
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append((m.text, m.location)) if m.type=='error' else None)
            check(page, args.url, args)
            assert not errors, errors
        finally:
            browser.close()
