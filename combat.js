'use strict';

// The game clock owns damage and cooldowns. Only the poses and paint below run at display speed.
function createCombatMotion(ui) {
  const {arena, player, foe, stride, spine, sleeve, grip} = ui;
  const hero = player.querySelector('.hero');
  const sprite = ui['foe-sprite'];
  const playerShade = player.parentNode.querySelector('.shadow');
  const foeShade = foe.parentNode.querySelector('.shadow');
  const canvas = ui['combat-fx'];
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const rad = Math.PI / 180;
  const clamp01 = n => Math.max(0, Math.min(1, n));
  let frame, heldAt, start, duration, shot, scene;
  let sequence = 0;

  function measure() {
    const w = arena.clientWidth, h = arena.clientHeight;
    const ratio = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    // Use untransformed layout coordinates so a hit never follows the previous knockback.
    const base = player.parentNode, target = foe.parentNode;
    const x = base.offsetLeft + base.offsetWidth / 2;
    const y = base.offsetTop + base.offsetHeight;
    const tx = target.offsetLeft + foe.offsetLeft + foe.offsetWidth / 2;
    const ty = target.offsetTop + foe.offsetTop + sprite.offsetHeight * .54;
    const size = hero.offsetHeight;
    const contact = tx - sprite.offsetWidth * (arena.classList.contains('english') ? .14 : .27);
    const advance = Math.max(14, contact - x - size * .665);
    return {w,h,x,y,tx,ty,contact,size,advance};
  }

  function equip(item) {
    const pen = ui['battle-weapon'];
    const src = 'assets/' + item.sprite + '.png';
    if (pen.getAttribute('href') === src) return;
    const starter = item.sprite === 'item_pencil';
    // The inventory sprites lie diagonally with their nib at the lower left.
    pen.setAttribute('x', starter ? -34 : -76);
    pen.setAttribute('width', starter ? 68 : 152);
    pen.setAttribute('transform', starter ? '' : 'rotate(150 0 -72)');
    pen.setAttribute('href', src);
  }

  function sample(keys, t) {
    const hi = keys.findIndex(key => key[0] > t);
    if (hi < 0) return keys[keys.length - 1];
    if (!hi) return keys[0];
    const a = keys[hi-1], b = keys[hi];
    const mix = (t - a[0]) / (b[0] - a[0]);
    return a.map((v, i) => v + (b[i] - v) * mix);
  }

  // Time from impact, step, elevation, torso, head, sleeve, pen, back foot, leading foot.
  const resting = [0, 0, 0, 0, 0, 0, 28, 0, 0];
  function prepare(seconds) {
    if (reduced.matches || heldAt != null || shot?.preparing) return;
    if (shot) stop();
    scene = measure();
    const up = sequence % 2 === 1;
    const aim = Math.max(-20, Math.min(22, ((scene.ty - scene.y) / scene.size + .38) * 145));
    const hit = [0,1,up ? .048 : .015,up ? 10 : 15,-9,up ? -27 : -46, (up ? 83 : 95) + aim,37,-25];
    shot = {preparing:true,up,keys:[
      [-160,...resting.slice(1)],
      [-98,-.12,-.033,up ? 7 : -9,up ? -10 : 6,up ? 16 : -59,up ? 107 : -7,12,-14],
      [-72,-.09,-.028,up ? 11 : -6,-4,up ? 5 : -67,up ? 128 : 1,18,-19],
      [-34,.52,up ? .008 : .062,7,-9,up ? -8 : -70,up ? 117 : 36,41,-32],
      hit,
      [38,...hit.slice(1)],
      [94,1.04,up ? .057 : -.03,up ? 4 : 19,-5,up ? -61 : -9,up ? 31 : 128,27,-22],
      [134,.9,0,10,-7,up ? -49 : -4,up ? 20 : 99,21,-26],
      [209,.31,.054,-5,2,-11,47,-14,18],
      [269,0,-.024,4,-6,0,32,9,-10],
      [324,...resting.slice(1)]
    ]};
    start = performance.now() + 1000 * seconds;
    duration = 324;
    player.classList.add('swinging');
    animate();
  }

  function pose(key) {
    const [,step,lift,lean,nod,arm,pen,back,front] = key;
    const dx = step * scene.advance, dy = -lift * scene.size;
    stride.setAttribute('transform', 'translate(' + dx * 490 / scene.size + ' ' + (-lift * 490) + ')');
    spine.setAttribute('transform', 'rotate(' + lean + ' 145 374)');
    ui['hero-head'].setAttribute('transform', 'rotate(' + nod + ' 147 221)');
    sleeve.setAttribute('transform', 'rotate(' + arm + ' 184 266)');
    grip.setAttribute('transform', 'translate(252 329) rotate(' + (pen - arm - lean) + ')');
    ui['rear-foot'].setAttribute('transform', 'rotate(' + back + ' 112 381)');
    ui['front-foot'].setAttribute('transform', 'rotate(' + front + ' 181 371)');
    playerShade.style.transform = 'translateX(' + dx + 'px) scale(' + (1 + dy / 75) + ')';
  }

  function impact(critical, skill, lethal, enemy) {
    if (reduced.matches) return;
    if (!shot?.preparing) prepare(.16);
    if (!shot) return;
    sequence++;
    const heavy = enemy.boss || enemy.sprite === 'dungeon-stone';
    const airborne = enemy.sprite === 'bat-green' || enemy.sprite === 'dungeon-skill';
    const force = (heavy ? .57 : 1) * (critical ? 1.3 : 1);
    const recoil = Math.max(5,Math.min(scene.w - scene.tx - sprite.offsetWidth * .43, scene.size * .19 * force));
    const height = (airborne ? 14 : 9) * force;
    // Hold the contact silhouette briefly before the bounce. Heavy enemies keep their weight.
    const hit = [24,2,0,.83,1.06,3,1,1.53];
    const reaction = lethal ? [
      hit, [62,6,0,1.13,.72,8,1,1.74],
      [172,recoil,-height * 1.7,.93,.95,23,.97,1.15],
      [285,recoil*1.25,0,.53,.48,42,.48,1],
      [343,recoil*1.3,0,.1,.08,65,0,1]
    ] : [
      hit,[58,recoil*.38,-2,.79,1.08,7,1,1.3],
      [119,recoil,-height,.97,1.02,force*11,1,1],
      [202,recoil*.46,1,1.11,.86,1,1,1],
      [264,-2,-2,.98,1.035,-3,1,1],
      [322,0,0,1,1,0,1,1]
    ];
    Object.assign(shot, {preparing:false,critical,skill,lethal,reaction});
    start = performance.now();
    duration = lethal ? 446 : 330;
    sprite.classList.remove('counter');
    hero.classList.remove('hurt');
    foe.classList.add('staggered');
    animate();
  }

  function react(t) {
    const [,x,y,sx,sy,angle,alpha,light] = sample(shot.reaction,t);
    foe.style.transform = 'translate(' + x + 'px,' + y + 'px) rotate(' + angle + 'deg) scale(' + sx + ',' + sy + ')';
    foe.style.opacity = alpha;
    foe.style.filter = light > 1 ? 'brightness(' + light + ') saturate(.7)' : '';
    foeShade.style.transform = 'translateX(' + x + 'px) scale(' + (1 + y/70) + ')';
    foeShade.style.opacity = alpha;
  }

  function polygon(color, points) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i=0;i<points.length;i+=2) ctx.lineTo(points[i],points[i+1]);
    ctx.closePath();
    ctx.fill();
  }

  function dash(t) {
    const p = clamp01((t + 72) / 240);
    if (p === 0 || p === 1) return;
    ctx.save();
    ctx.translate(scene.x,scene.y);
    ctx.globalAlpha = Math.sin(Math.PI * Math.sqrt(p)) * .72;
    const width = Math.min(scene.x - 6, scene.size * .45);
    for (let i=0;i<5;i++) {
      const x = -width * (i+1)/5 * Math.sqrt(p);
      const y = -Math.sin(Math.PI*p) * (i%2 ? 11 : 5);
      ctx.beginPath();
      ctx.ellipse(x,y,(11-i)*Math.sin(Math.PI*p),5-i*.5,0,0,Math.PI*2);
      ctx.fillStyle = '#fff4d8';
      ctx.fill();
    }
    for (let i=0;i<3;i++) {
      const x = scene.advance * Math.min(1,p*3) - scene.size*.24;
      const y = -scene.size * (.16+i*.13);
      polygon(i===1 ? '#9cf8c8' : '#ffffed',[-width*.78,y+2,x,y-2,x-5,y+2]);
    }
    ctx.restore();
  }

  function arc(t, tint) {
    if (t < -48 || t > 160) return;
    const p = clamp01((t + 48)/142);
    ctx.save();
    ctx.translate(scene.contact,scene.ty);
    const size = scene.size/150;
    ctx.scale(size,shot.up ? -size * .64 : size);
    ctx.rotate((p-.34)*1.18);
    ctx.globalAlpha = clamp01(1 + t/48) * clamp01((160-t)/106);
    // Three tapering brush strokes with a bright, narrow cutting edge.
    ctx.fillStyle = tint;
    ctx.beginPath();
    ctx.moveTo(-104,-89);
    ctx.bezierCurveTo(-32,-90,60,-11,-30,60);
    ctx.bezierCurveTo(17,11,-24,-62,-104,-89);
    ctx.fill();
    ctx.fillStyle = '#ffffec';
    ctx.beginPath();
    ctx.moveTo(-90,-86);
    ctx.bezierCurveTo(-25,-80,51,-9,-26,56);
    ctx.bezierCurveTo(33,-6,-31,-69,-90,-86);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-63,-86);
    ctx.quadraticCurveTo(9,-59,17,-16);
    ctx.quadraticCurveTo(2,-59,-63,-86);
    ctx.fill();
    ctx.restore();
  }

  function burst(t, tint) {
    const p = clamp01(t/295);
    const power = shot.critical || shot.lethal;
    ctx.save();
    ctx.translate(scene.contact+3,scene.ty);
    const r = scene.size / 148 * (power ? 1.13 : .94);
    ctx.scale(r,r);
    if (t < 132) {
      ctx.save();
      const size = (.73 + .33 * Math.sin(t * Math.PI / 96)) * clamp01((132-t)/52);
      ctx.scale(size,size);
      ctx.rotate(shot.up ? .28 : -.22);
      const star = [-7,-9,-3,-43,5,-12,28,-24,14,-5,48,2,12,8,22,28,5,14,-3,37,-8,11,-27,20,-15,2,-35,-13,-13,-7,-25,-28];
      polygon(power ? '#f78c24' : '#27b691',star);
      ctx.scale(.83,.83);
      polygon(tint,star);
      ctx.scale(.69,.69);
      polygon('#fffff2',star);
      ctx.restore();
    }
    for(let i=0;i<(power ? 13 : 8);i++) {
      const angle = (i * 137.5 + (shot.up ? 21 : -8))*rad;
      const end = .66 + i%4 * .11;
      const u = clamp01(p/end);
      if (u===1) continue;
      const radius = (1-(1-u)**2)*(46+i%5*9);
      const length = (1-u)*(i%3===1 ? 9 : 18);
      const breadth = (1-u)*(i%3===1 ? 4 : 2.4);
      ctx.save();
      ctx.translate(radius*Math.cos(angle),radius*Math.sin(angle)+u*u*24);
      ctx.rotate(angle+u*.6);
      polygon(i%2===0 ? '#fffade' : tint,[-length,0,0,-breadth,length*.44,0,0,breadth]);
      ctx.restore();
    }
    if (shot.skill && t<260) {
      ctx.globalAlpha = clamp01((260-t)/108);
      const edge = 18 + 70 * clamp01(t/85);
      polygon('#79ffe9',[-61,28,edge,21,edge-7,27,-51,32]);
      polygon('#f7ffdb',[-41,35,edge-8,30,edge-27,34]);
    }
    ctx.restore();
  }

  function finish(t) {
    const p = clamp01((t-154)/292);
    if (p === 0 || p === 1) return;
    ctx.save();
    ctx.translate(scene.tx + scene.size * .09,scene.ty);
    const unit = scene.size/150;
    ctx.scale(unit,unit);
    for (let i=0;i<7;i++) {
      const a = i*2.4;
      const d = (1-(1-p)**3) * (33+i%3*15);
      const x = Math.sin(a)*d, y = Math.cos(a)*d*.73+16*p*p;
      const s = (i%2 ? 6 : 11) * Math.sin(Math.PI * p);
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(.7*p);
      ctx.scale(s,s);
      polygon(i%2 ? '#ffbf32' : '#fff7ad', [0,-1,.2,-.22,.74,0,.2,.24,0,1,-.2,.22,-.74,0,-.2,-.22]);
      ctx.restore();
    }
    ctx.restore();
  }

  function paint(t) {
    ctx.clearRect(0,0,scene.w,scene.h);
    pose(sample(shot.keys,t));
    dash(t);
    const tint = shot.skill ? '#79ffec' : shot.critical || shot.lethal ? '#ffda4e' : '#78f9bb';
    arc(t,tint);
    if (shot.preparing) return;
    react(t);
    burst(t,tint);
    if (shot.lethal) finish(t);
  }

  function stop() {
    cancelAnimationFrame(frame);
    if (!shot) return;
    pose(resting);
    ctx.clearRect(0,0,scene.w,scene.h);
    player.classList.remove('swinging');
    foe.classList.remove('staggered');
    for (const node of [foe,foeShade]) {
      node.style.transform = node.style.filter = node.style.opacity = '';
    }
    shot = null;
  }

  function animate() {
    cancelAnimationFrame(frame);
    if (heldAt != null || !shot) return;
    const t = performance.now() - start;
    if ((!shot.preparing && t >= duration) || reduced.matches) return stop();
    paint(shot.preparing ? Math.min(0,t) : t);
    frame = requestAnimationFrame(animate);
  }

  function pause(hold) {
    if (hold && heldAt == null) {
      heldAt = performance.now();
      cancelAnimationFrame(frame);
    } else if (!hold && heldAt != null) {
      if (shot) start += performance.now() - heldAt;
      heldAt = null;
      animate();
    }
  }

  function reset() {
    stop();
    pose(resting);
    sprite.classList.remove('counter');
    hero.classList.remove('hurt');
  }

  new ResizeObserver(() => { if (shot) scene = measure(); }).observe(arena);
  scene = measure();
  return {equip,prepare,impact,pause,reset};
}
