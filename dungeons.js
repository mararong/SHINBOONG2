'use strict';

const DUNGEON_TIME = 20;
const HUNTS_PER_KEY = 30;
const MAX_KEYS = 3;
const MAX_UNDERLINE = 20;
const UNDERLINE_PERCENT = 5;
const dungeons = [
  {id:'gold', name:'매점 금고', monster:'금화 주머니', hpFactor:1.65, attackFactor:0.55,
    currency:'gold', rewardName:'골드', icon:'tile_coin.png'},
  {id:'stone', name:'수정 광산', monster:'수정 골렘', hpFactor:1.85, attackFactor:0.48,
    currency:'stones', rewardName:'강화석', icon:'stone.svg'},
  {id:'skill', name:'비밀 서고', monster:'마법 교과서', hpFactor:1.5, attackFactor:0.6,
    currency:'skillNotes', rewardName:'스킬 노트', icon:'ui/note.png'}
];

function rechargeKeys(save, kills) {
  const total = save.dungeonProgress + kills;
  save.dungeonProgress = total % HUNTS_PER_KEY;
  const earned = Math.floor(total / HUNTS_PER_KEY);
  if (!earned) return;
  for (const {id} of dungeons) {
    save.dungeonKeys[id] = Math.min(MAX_KEYS, save.dungeonKeys[id] + earned);
  }
}

// Skip exam bosses so their one-time reward multiplier never affects a dungeon.
function dungeonStage(best) {
  return stages[previousHunt(best + 1)];
}

function dungeonReward(dungeon, stage, goldGain) {
  if (dungeon.id === 'skill') return 3 + stage.unit.index;
  if (dungeon.id === 'gold') return Math.floor(10 * stage.gold * goldGain / 100);
  const min = Math.ceil(stage.gold / 5);
  const max = Math.floor(stage.gold / 4);
  return 10 * (min + max) / 2;
}

function dungeonEnemy(dungeon, stage, goldGain) {
  return {
    dungeon, index:stage.index, unit:stage.unit, name:dungeon.monster,
    sprite:'dungeon-' + dungeon.id, mark:'', boss:false,
    hp:Math.round(stage.hp * dungeon.hpFactor),
    attack:Math.max(1, Math.round(stage.attack * dungeon.attackFactor)),
    reward:dungeonReward(dungeon, stage, goldGain)
  };
}

function underlineCost(level) {
  return 3 + level;
}

function enterDungeon(id) {
  const dungeon = dungeons.find(entry => entry.id === id);
  if (!dungeon || !state.dungeonKeys[id] || paused || encounter.recovering || encounter.timeLimit) return;
  const stage = dungeonStage(state.best);
  elements.toast.hidden = true;
  elements.effects.replaceChildren();
  startEncounter(dungeonEnemy(dungeon, stage, stat('goldGain')));
  sound('boss');
}

function leaveDungeon() {
  if (encounter.enemy.dungeon && !encounter.respawn) failChallenge('퇴장');
}

// A run is transient. Spend its key and credit its one reward in the same save.
function clearDungeon(enemy) {
  const {dungeon, reward} = enemy;
  state.dungeonKeys[dungeon.id]--;
  state[dungeon.currency] += reward;
  persist();
  const drops = showEffect('', 'coin');
  drops.innerHTML = '<img src="assets/' + dungeon.icon + '" alt="">+' + displayNumber(reward);
  sound('gold');
  notify(dungeon.name + ' 클리어 · ' + dungeon.rewardName + ' +' + fmt(reward));
  refresh();
  if (dungeon.id === 'skill' && elements.dialog.open && elements.dialog.querySelector('.skill-info')) showSkillInfo();
}

function renderDungeonCard(dungeon, stage) {
  const current = encounter.enemy.dungeon === dungeon;
  const enemy = current ? encounter.enemy : dungeonEnemy(dungeon, stage, stat('goldGain'));
  const keys = state.dungeonKeys[dungeon.id];
  const exiting = current && !encounter.respawn;
  const busy = paused || encounter.recovering || encounter.timeLimit;
  const disabled = !exiting && (busy || !keys);
  let label = '입장';
  if (current) label = exiting ? '나가기' : '완료';
  else if (!keys) label = '열쇠 부족';
  else if (busy) label = paused ? '일시정지' : '대기';
  return `<article class="dungeon-card${current ? ' active' : ''}" data-theme="${enemy.sprite}">
    <img class="guardian" src="assets/${enemy.sprite}.webp" alt="${enemy.name}">
    <div class="dungeon-copy">
      <h3>${dungeon.name}</h3>
      <small>체력 ${displayNumber(enemy.hp)} · 공격 ${displayNumber(enemy.attack)}</small>
      <strong><img src="assets/${dungeon.icon}" alt="">${dungeon.rewardName} +${fmt(enemy.reward)}</strong>
    </div>
    <div class="dungeon-action">
      <span><img src="assets/ui/key.png" alt="열쇠">${keys} / ${MAX_KEYS}</span>
      <button class="${exiting ? 'secondary' : 'primary'}" data-action="${exiting ? 'leave-dungeon' : 'enter-dungeon'}"
        data-id="${dungeon.id}" aria-label="${dungeon.name} ${label}" ${disabled ? 'disabled' : ''}>${label}</button>
    </div>
  </article>`;
}

function renderDungeons() {
  const stage = dungeonStage(state.best);
  return `<div class="panel-heading dungeon-heading">
      <h2>던전</h2><small>${stage.code} 기준 · 제한 ${DUNGEON_TIME}초</small>
      <button class="secondary" data-action="skill-info">${image('ui/note')}<b>${fmt(state.skillNotes)}</b> 스킬 강화 ${icon('chevron-right')}</button>
    </div>
    <div class="key-progress">
      <span>일반 사냥 ${state.dungeonProgress} / ${HUNTS_PER_KEY}</span>
      <span class="track"><i style="width:${100 * state.dungeonProgress / HUNTS_PER_KEY}%"></i></span>
      <span>던전별 열쇠 +1</span>
    </div>
    <div class="dungeon-list">${dungeons.map(dungeon => renderDungeonCard(dungeon, stage)).join('')}</div>`;
}

function underlineEffect(level) {
  const bonus = level ? ' + 타격 피해의 ' + level * UNDERLINE_PERCENT + '%' : '';
  return '추가 피해 ' + UNDERLINE_BONUS_DAMAGE + bonus;
}

function showSkillInfo() {
  const level = state.underlineLevel;
  const unlocked = state.best >= FIRST_EXAM;
  const maxed = level >= MAX_UNDERLINE;
  const cost = underlineCost(level);
  const ready = unlocked && !maxed && state.skillNotes >= cost;
  const effect = maxed ? '' : `<p>다음 · ${underlineEffect(level+1)}</p>`;
  const action = maxed ? '최대 강화' : '강화 · 노트 ' + cost + '개';
  showDialog('스킬 강화', `<div class="skill-info">
    <div class="skill-effect">${image('ui/note')}<div>
      <h3>밑줄 긋기 +${level}</h3>
      <p>10번째 공격에 ${underlineEffect(level)}</p>
      ${effect}
    </div></div>
    <p>${unlocked ? '비밀 서고에서 스킬 노트를 얻을 수 있어.' : '1-15 쌍받침 대왕을 처치하면 모아 둔 노트로 강화할 수 있어.'}</p>
    <div class="skill-cost"><b>스킬 노트 ${fmt(state.skillNotes)}개 보유</b>
      <button class="primary" data-action="upgrade-skill" ${ready ? '' : 'disabled'}>${action}</button>
    </div>
  </div>`);
}

function upgradeSkill() {
  const cost = underlineCost(state.underlineLevel);
  if (state.best < FIRST_EXAM || state.underlineLevel >= MAX_UNDERLINE || state.skillNotes < cost) return;
  state.skillNotes -= cost;
  state.underlineLevel++;
  persist();
  refresh();
  showSkillInfo();
  sound('upgrade');
  elements.dialog.querySelector('[data-action="upgrade-skill"]')?.focus({preventScroll:true});
}
