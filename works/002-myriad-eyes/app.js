(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const body = document.body;
  const canvas = $('#print'), printer = Press.printer(canvas);
  const bits = new Uint8Array(Press.bytes);
  const params = new URLSearchParams(location.search);
  const compact = matchMedia('(max-width:960px),(max-height:629px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const layers = $$('.layers button'), inks = $$('.inks button');
  const scrub = $('#scrub'), light = $('#light');
  const speeds = [1, .5, .25, 2];
  const exhibition = {flags: 15, ink: 0};
  const study = {flags: 15, ink: 0, pitch: 1, light: 0, x: 360, y:384};
  let source, hills, photo, plate, state = exhibition;
  let frame = Math.min(99, Math.max(0, Math.floor(+params.get('frame') || 0)));
  let running = !reduced.matches && !params.has('frame'), speed = 0;
  let raf = 0, tick = 0, start = 0, dirty = true, toastTimer, idleTimer;
  const icon = id => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';

  function ornament(id, n, rx, ry) {
    let pattern = '';
    for (let i = 0; i < n; i++) {
      const theta = i * 180 / n;
      const size = rx * (1 + .14*Math.sin(8*theta*Math.PI/180));
      pattern += '<ellipse rx="'+size+'" ry="'+ry+'" transform="rotate('+theta+')"/>';
    }
    $(id).innerHTML = pattern;
  }
  ornament('#lathe', 32, 56, 19);
  ornament('#rosette', 13, 14, 5);
  layers.forEach(b => {
    b.insertAdjacentHTML('beforeend', icon('open'));
    b.lastElementChild.classList.add('visibility');
  });

  function status(message, delay=2000) {
    clearTimeout(toastTimer);
    $('#status').textContent = message;
    if (delay) toastTimer = setTimeout(() => $('#status').textContent = '', delay);
  }
  function paint(n = frame) {
    if (!source && state === exhibition) return;
    if (!dirty && n === frame) return;
    frame = n;
    if (state === study) NewPrint.draw(bits, plate, frame, state.flags, study.x, study.y);
    else source(bits, frame, state.flags);
    printer.print(bits);
    $('#frame').textContent = String(frame+1).padStart(3, '0');
    scrub.value = frame;
    scrub.style.setProperty('--pos', (frame/99*100)+'%');
    dirty = false;
  }
  function update() {
    dirty = true;
    paint();
  }
  function loop(now) {
    const elapsed = Math.max(0, now-tick);
    const n = (start + Math.floor(elapsed * speeds[speed] / 20)) % Press.count;
    paint(n);
    raf = requestAnimationFrame(loop);
  }
  function play(on) {
    cancelAnimationFrame(raf);
    running = on;
    $('#toggle').innerHTML = icon(on ? 'pause' : 'play');
    const label = on ? '暂停' : '播放';
    $('#toggle').title = label + ' (空格)';
    $('#toggle').setAttribute('aria-label', label);
    tick = performance.now();
    start = frame;
    if (running && !document.hidden) raf = requestAnimationFrame(loop);
  }
  function seek(n) {
    play(false);
    paint((n + 100) % 100);
  }
  document.addEventListener('visibilitychange', () => play(running));
  reduced.addEventListener('change', () => { if (reduced.matches) play(false); });
  new ResizeObserver(() => { if (!dirty) printer.present(); }).observe(canvas);
  $('#toggle').onclick = () => play(!running);
  $('#speed').onclick = e => {
    speed = (speed + 1) % speeds.length;
    e.currentTarget.textContent = speeds[speed] + '×';
    play(running);
  };
  scrub.oninput = () => seek(+scrub.value);

  function controls() {
    layers.forEach(b => {
      const show = !!(state.flags & +b.dataset.layer);
      b.setAttribute('aria-pressed',show);
      b.querySelector('.visibility use').setAttribute('href', show ? '#open' : '#shut');
    });
    inks.forEach((b,i) => b.setAttribute('aria-pressed',i === state.ink));
    const {ink, paper} = inks[state.ink].dataset;
    printer.tint(ink, paper || '#ffffff');
    update();
  }
  layers.forEach(b => {
    b.title = '显示或隐藏图层，按住 Shift 点击可单独查看';
    b.onclick = e => {
      const bit = +b.dataset.layer;
      if (e.shiftKey) state.flags = state.flags === bit ? 15 : bit;
      else if (state.flags === bit) {
        status('请至少保留一个图层');
        return;
      } else state.flags ^= bit;
      controls();
    };
  });
  inks.forEach((b,i) => {
    b.style.setProperty('--color', b.dataset.ink);
    b.onclick = () => { state.ink = i; controls(); };
  });
  $('#reset').onclick = () => {
    state.ink = 0;
    state.flags = 15;
    if (state === study) {
      Object.assign(study, {pitch:1, light:0, x:360, y:384});
      screenPlate();
    }
    controls();
  };

  function screenPlate() {
    if (!photo && !hills) hills = NewPrint.mountains();
    plate = Press.screen(photo || hills, study.light, study.pitch);
    light.value = study.light;
    light.style.setProperty('--pos', (study.light + 50)+'%');
    $('output').textContent = study.light > 0 ? '+'+study.light : study.light;
    $('#pitch b').textContent = study.pitch+' px';
  }
  function edit(on) {
    body.classList.toggle('editing', on);
    state = on ? study : exhibition;
    if (on && !plate) screenPlate();
    $('#mobile-name').textContent = on ? '试印' : '万目';
    $('#mode svg:first-child use').setAttribute('href', on ? '#back' : '#create');
    $('#mode svg:last-child').style.visibility = on ? 'hidden' : '';
    canvas.setAttribute('aria-label', on ? '试印。拖动眼核，点击播放或暂停。' :
      '万目，黑白动态版画。点击播放或暂停，左右拖动逐帧查看。');
    controls();
  }
  $('#mode').onclick = () => {
    const on = state !== study;
    edit(on);
    tools(false);
    if (on && compact.matches) status('滑动画面移动眼核，在制版工具中换图', 2800);
  };
  light.oninput = () => { study.light = +light.value; screenPlate(); update(); };
  $('#pitch').onclick = () => {
    study.pitch = study.pitch % 3 + 1;
    screenPlate();
    update();
  };
  function replace(gray) {
    photo = gray;
    study.light = 0;
    study.flags |= 1;
    screenPlate();
    controls();
    tools(false);
  }
  $('#sample').onclick = () => replace(null);
  $('#choose').onclick = () => $('#photo').click();
  $('#photo').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    try {
      const bitmap = await createImageBitmap(file);
      const gray = Press.luminance(bitmap);
      bitmap.close();
      replace(gray);
      status('已在本地制版，拖动画面可移动眼核');
    } catch {
      status('无法读取图片，请试试 JPG 或 PNG');
    }
  };

  new ResizeObserver(([entry]) => {
    if (entry.contentRect.height > 0 && compact.matches) {
      body.style.setProperty('--sheet', $('#panel').offsetHeight+'px');
    }
  }).observe($('#panel'));
  function tools(show) {
    body.classList.toggle('tools-open',show);
    $('.shade').hidden = !show;
    $('#tools').setAttribute('aria-expanded',show);
    for (const node of [$('.top'), $('.art'), $('footer')]) node.inert = show;
    if (show) $('#done').focus({preventScroll:true});
    else if (compact.matches && $('#panel').contains(document.activeElement)) $('#tools').focus();
  }
  compact.addEventListener('change', () => tools(false));
  $('#tools').onclick = () => tools(true);
  $('#done').onclick = $('.shade').onclick = () => tools(false);

  function wakeExit() {
    if ($('#exit').hidden) return;
    clearTimeout(idleTimer);
    $('#exit').classList.remove('idle');
    idleTimer = setTimeout(() => $('#exit').classList.add('idle'), 1600);
  }
  function immerse(on) {
    tools(false);
    body.classList.toggle('focus', on);
    $('#exit').hidden = !on;
    wakeExit();
  }
  $('#focus').onclick = () => immerse(true);
  $('#exit').onclick = () => immerse(false);
  document.addEventListener('pointermove', wakeExit);
  document.addEventListener('pointerdown', wakeExit);

  $$('[data-save]').forEach(button => button.onclick = () => {
    if (dirty) return;
    const name = (state === study ? 'proof-' : 'myriad-eyes-') + String(frame+1).padStart(3,'0');
    printer.exportPNG(blob => {
      if (!blob) return status('导出失败，请重试');
      const a = document.createElement('a');
      a.download = name + '.png';
      a.href = URL.createObjectURL(blob);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    });
  });

  let drag;
  canvas.onpointerdown = e => {
    if (e.button !== 0 || drag) return;
    canvas.setPointerCapture(e.pointerId);
    drag = {id:e.pointerId, x:e.clientX, y:e.clientY, n:frame, paused:!running};
  };
  canvas.onpointermove = e => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx,dy)<4) return;
    drag.moved = true;
    const rect = canvas.getBoundingClientRect();
    if (state === study) {
      study.x = Math.round((e.clientX-rect.left)*720/rect.width);
      study.y = Math.round((e.clientY-rect.top)*1280/rect.height);
      if (!(state.flags & 2)) { state.flags |= 2; controls(); }
      else update();
    } else {
      seek(drag.n + Math.round(100 * dx / rect.width) % 100);
    }
  };
  canvas.onpointerup = e => {
    if (drag?.id !== e.pointerId) return;
    if (!drag.moved) play(drag.paused);
    drag = null;
  };
  canvas.onlostpointercapture = () => { drag = null; };
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (body.classList.contains('tools-open')) tools(false);
      else if (body.classList.contains('focus')) immerse(false);
      else if (state === study) edit(false);
      return;
    }
    if (body.classList.contains('tools-open')) return;
    if (e.key === ' ' && (!e.target.closest('button,a') || !e.target.matches(':focus-visible'))) {
      e.preventDefault();
      play(!running);
    }
    if (e.key.toLowerCase() === 'f') immerse(!body.classList.contains('focus'));
    if (e.target.tagName !== 'INPUT' && ['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault();
      seek(frame + (e.key === 'ArrowRight' ? 1 : -1));
    }
  });

  if (params.has('focus')) immerse(true);
  if (params.has('study')) edit(true);
  play(running);
  Press.readPlates(window.MyriadPlates).then(fn => {
    source = fn;
    delete window.MyriadPlates;
    controls();
    play(running);
  }).catch(error => {
    console.error(error);
    if (state === exhibition) play(false);
    status('动态版片载入失败，请用新版浏览器打开。仍可使用「自己制版」。', 6000);
  });
})();
