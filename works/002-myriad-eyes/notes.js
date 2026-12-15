(() => {
  const $ = s => document.querySelector(s);
  const labels = {
    figure: ['合印　·　第 1 帧，四层同时可见。', '人物手托线团的合印画面'],
    still: ['底版　·　估计出的竖线，遮挡部分按邻近线纹补齐。', '仅保留人物、衣褶和光环的竖线'],
    movement: ['运动分布　·　亮度按翻转次数的平方根显示，24 次以上为白。', '指尖不动，多条明亮的运动轨迹环绕眼核']
  };
  const buttons = document.querySelectorAll('#compare button');
  buttons.forEach(button => button.onclick = () => {
    const name = button.dataset.image;
    $('#sheet').src = 'assets/' + name + '.webp';
    $('#sheet').alt = labels[name][1];
    $('#legend').textContent = labels[name][0];
    buttons.forEach(b => b.setAttribute('aria-pressed',b === button));
  });

  const rank = [0,4,2,6,1,5,3,7];
  $('.indices').innerHTML = rank.map((_,i) => '<span>'+i+'</span>').join('');
  function printScale() {
    const v = +$('#level').value, colors = rank.map(k => k < v ? '#000' : '#fff');
    $('#level').style.setProperty('--pos',v * 25 + '%');
    $('.cell').innerHTML = colors.map(c => '<span style="background:'+c+'"></span>').join('');
    const stripe = colors.map((c,i) => c+' '+i+'px '+(i+1)+'px').join(',');
    $('.tile').style.background = 'repeating-linear-gradient(90deg,' + stripe + ')';
    $('#tone').style.background = 'hsl(0 0% '+(100-v*12.5)+'%)';
    $('output[for=level]').textContent = v+' / 8';
  }
  function orbit() {
    const track = $('#track'), t = +$('#phase').value/100;
    const len = track.getTotalLength();
    let glyphs = '';
    for (let i=0; i<18; i++) {
      const u = (i+t)/18, p = track.getPointAtLength(u*len);
      const q = track.getPointAtLength(u*len+1);
      const angle = Math.atan2(q.y-p.y, q.x-p.x)*180/Math.PI;
      const size = Math.sin(u*Math.PI)**.6;
      if (size < .01) continue;
      const transform = 'translate('+p.x+' '+p.y+') rotate('+angle+') scale('+size+')';
      glyphs += '<path d="M18 0 -13 -9 -7 0 -13 12Z M-13 -9 -1 5 18 0 -7 0" transform="'+transform+'" stroke-width="1.3" fill="none" stroke="'+(i===8?'#b3321d':'#171714')+'"/>';
    }
    $('#trail').innerHTML = glyphs;
    $('#phase').style.setProperty('--pos', $('#phase').value+'%');
    $('output[for=phase]').textContent = t.toFixed(2);
  }
  $('#level').oninput = printScale;
  $('#phase').oninput = orbit;
  printScale();
  orbit();
})();
