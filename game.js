'use strict';

const STORAGE_KEY = 'shinbungi-v2';
const LEGACY_STORAGE_KEY = 'shinbungi-v1';
const RESET_KEY = 'shinbungi-reset';
const COMBAT_POWER_MULTIPLIER = 10;
const DRAW_COST = 50;
const DRAW_CHEST_MS = 620;
const DRAW_CARD_MS = 515;
const DRAW_STAGGER_MS = 82;
const DRAW_AMOUNTS = [1, 10, 30, 100];
const BULK_DRAW_AMOUNT = 30;
const DRAW_SETTLE_MS = 290;
const KILL_TARGET = 5;
const BOSS_TIME = 20;
const OFFLINE_LIMIT = 8 * 3600;
const HUNT_QUEST_GOAL = 10;
const LEGACY_HUNT_QUEST_GOAL = 30;
const MONSTER_SPEED = 1; // attacks per second for every enemy, including the boss
const UNDERLINE_BONUS_DAMAGE = 12;
const RESPAWN_TIME = 0.55;
const EPSILON = 1e-7;
const upgrades = [
  {id:'attack', name:'공격력', art:'ui/hunt', base:10, step:2, gearType:'weapon', first:25, next:35, factor:1.16, max:Infinity},
  {id:'health', name:'최대 체력', art:'ui/health', base:100, step:20, gearType:'uniform', first:30, next:40, factor:1.16, max:Infinity},
  {id:'speed', name:'공격 속도', art:'ui/speed', base:1, step:0.1, unit:'회/초', first:2000, next:5000, factor:2.3, max:10},
  {id:'critChance', name:'치명타 확률', art:'icons/crosshair', base:0, step:1, unit:'%', first:120, next:150, factor:1.075, max:100},
  {id:'critDamage', name:'치명타 피해', art:'icons/sparkles', base:100, step:2, unit:'%', first:800, next:1000, factor:1.035, max:200},
  {id:'goldGain', name:'골드 획득량', art:'tile_coin', base:100, step:5, unit:'%', first:35, next:45, factor:1.12, max:20}
];
const upgradeById = Object.fromEntries(upgrades.map(def => [def.id, def]));
const growthQuests = [
  {id:'upgrade', name:'공격력 1회 강화', goal:1, progress:save => save.levels.attack},
  {id:'kill', name:'몬스터 10마리 처치', goal:10, progress:save => save.kills},
  {id:'stage-1-3', name:'스테이지 1-3 클리어', goal:1, progress:save => Number(save.best >= 2)},
  {id:'health', name:'최대 체력 1회 강화', goal:1, progress:save => save.levels.health},
  {id:'stage-1-6', name:'스테이지 1-6 클리어', goal:1, progress:save => Number(save.best >= 5)},
  {id:'stage-1-9', name:'스테이지 1-9 클리어', goal:1, progress:save => Number(save.best >= 8)},
  {id:'boss', name:'쌍받침 대왕 처치', goal:1, progress:save => Number(save.best >= FIRST_EXAM)},
  {id:'stage-2-1', name:'스테이지 2-1 클리어', goal:1, progress:save => Number(save.best >= STAGES_PER_UNIT)},
  {id:'stage-2-3', name:'영어 알파벳 단원 클리어', goal:1, progress:save => Number(save.best >= 2 * STAGES_PER_UNIT - 1)},
  ...units.flatMap((unit, index) => {
    if (index < 2) return [];
    const start = index * STAGES_PER_UNIT;
    return [
      {id:'unit-' + index + '-8', name:'스테이지 ' + stages[start+7].code + ' 클리어', goal:1,
        progress:save => Number(save.best >= start+7)},
      {id:'unit-' + index + '-exam', name:unit.bossName + ' 처치', goal:1,
        progress:save => Number(save.best >= start+STAGES_PER_UNIT-1)}
    ];
  })
].map(quest => ({...quest, reward:500}));
const repeatQuests = [
  {id:'review', name:'사냥 10마리', goal:HUNT_QUEST_GOAL, reward:150, claims:'huntClaims',
    progress:save => Math.max(0, save.kills - save.bossKills) + save.offlineKills},
  {id:'boss-repeat', name:'보스 1회 처치', goal:1, reward:500, claims:'bossQuestClaims',
    progress:save => save.bossKills}
];
const elements = {};
document.querySelectorAll('[id]').forEach((element) => { elements[element.id] = element; });
const motion = createCombatMotion(elements);
const number = new Intl.NumberFormat('ko-KR');
const compactNumber = new Intl.NumberFormat('ko-KR',{notation:'compact',maximumFractionDigits:1});
const wholeCompactNumber = new Intl.NumberFormat('ko-KR',{notation:'compact',maximumFractionDigits:0});
const fmt = (value) => number.format(value);
const bonusText = (percent) => '+' + fmt(percent) + '%';
const icon = (name) => '<img src="assets/icons/' + name + '.png" alt="">';
const image = (name) => '<img src="assets/' + name + '.png" alt="">';
const stoneIcon = '<img src="assets/stone.svg" alt="강화석">';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const tabs = ['hunt', 'growth', 'gear', 'dungeon', 'course', 'draw'];

function freshSave() {
  return {
    version:2, curriculum:1, gold:0, gems:0, stones:0, stage:0, stageKills:0, best:-1, kills:0, finished:false,
    levels:Object.fromEntries(upgrades.map(def => [def.id, 0])), claimed:[], equipped:{weapon:'starter',uniform:null},
    items:{starter:{count:0,level:1}}, draws:0, sound:false, savedAt:Date.now(),
    offlineKills:0, bossKills:0, huntClaims:0, bossQuestClaims:0, retreat:null, goldRemainder:0,
    dungeonKeys:Object.fromEntries(dungeons.map(({id}) => [id, 1])),
    dungeonProgress:0, skillNotes:0, underlineLevel:0
  };
}

function readSaveGeneration() {
  try {
    return localStorage.getItem(RESET_KEY);
  } catch {
    return null;
  }
}

const saveGeneration = readSaveGeneration();
const saveKey = saveGeneration ? STORAGE_KEY + '-' + saveGeneration : STORAGE_KEY;

function load() {
  const initial = freshSave();
  try {
    const stored = localStorage.getItem(saveKey);
    const saved = JSON.parse(stored ?? (saveGeneration ? null : localStorage.getItem(LEGACY_STORAGE_KEY)));
    if (!saved?.levels || !saved.items) return initial;
    const result = {...initial,...saved,levels:{...initial.levels,...saved.levels},version:2};
    for (const {id} of dungeons) {
      const keys = saved.dungeonKeys?.[id];
      if (Number.isInteger(keys)) initial.dungeonKeys[id] = clamp(keys, 0, MAX_KEYS);
    }
    result.dungeonKeys = initial.dungeonKeys;
    result.dungeonProgress = clamp(Math.floor(result.dungeonProgress) || 0, 0, HUNTS_PER_KEY - 1);
    result.underlineLevel = clamp(Math.floor(result.underlineLevel) || 0, 0, MAX_UNDERLINE);
    if (!Number.isSafeInteger(result.skillNotes) || result.skillNotes < 0) result.skillNotes = 0;
    for (const {id, max} of upgrades) {
      const level = Number(result.levels[id]);
      result.levels[id] = Number.isFinite(level) ? clamp(Math.floor(level), 0, max) : 0;
    }
    if (!saved.curriculum) migrateCampaign(result);
    for (const item of Object.values(result.items)) {
      if (item && typeof item === 'object') item.level = clamp(Math.floor(Number(item.level) || 1), 1, MAX_EQUIPMENT_LEVEL);
    }
    result.bossKills = saved.bossKills ?? Number(Boolean(saved.bossWon));
    result.huntClaims = saved.huntClaims ?? (saved.reviewClaims ?? 0) * LEGACY_HUNT_QUEST_GOAL / HUNT_QUEST_GOAL;
    delete result.bossWon;
    delete result.reviewClaims;
    delete result.earnedGold;
    delete result.goldQuestClaims;
    if (typeof saved.equipped === 'string') {
      const legacy = {starter:'starter',pencil:'weapon-0-1',ruler:'weapon-0-2',red:'weapon-1-0',blue:'weapon-1-2',star:'weapon-3-0'};
      result.items = {...initial.items};
      for (const [id, item] of Object.entries(saved.items)) {
        if (legacy[id]) result.items[legacy[id]] = item;
      }
      result.equipped = {weapon:legacy[saved.equipped] || 'starter',uniform:null};
      delete result.pity;
    }
    return result;
  } catch {
    elements['save-indicator'].textContent = '저장 데이터를 읽을 수 없음';
    return initial;
  }
}

function migrateCampaign(save) {
  const oldStage = save.stage;
  const english = save.bossWon;
  if (english) {
    save.stage = save.finished ? 2 * STAGES_PER_UNIT : STAGES_PER_UNIT + Math.max(0, oldStage - 9);
    if (save.finished) save.stageKills = 0;
  } else if (oldStage === 8 && save.stageKills >= KILL_TARGET) {
    save.stage = FIRST_EXAM;
    save.stageKills = 0;
  }
  save.best = save.stage - 1;
  save.finished = false;
  if (save.retreat && save.retreat.stage >= 9) save.retreat.stage += STAGES_PER_UNIT - 9;
}

const state = load();

function currentDrawLevel() {
  return drawLevel(state.draws);
}

let activeTab = 'hunt';
let selectedPool = 'weapon';
let inventoryType = 'weapon';
let questTab = 'growth';
let inspectedId = null;
let drawView;
let drawTimer;
let batch = 1;
let paused = false;
let tabHidden = document.hidden;
let encounter;
let previous = performance.now();
let toastTimer;
let skillStrikes = 0;
let lastPanelMarkup;
let lastQuestMarkup;
let audio;

function persist() {
  state.savedAt = Date.now();
  try {
    if (localStorage.getItem(RESET_KEY) !== saveGeneration) return;
    localStorage.setItem(saveKey, JSON.stringify(state));
    elements['save-indicator'].textContent = '자동 저장';
  } catch {
    elements['save-indicator'].textContent = '브라우저 저장 공간에 접근할 수 없음';
  }
}

function gearBonus(id) {
  return equipmentPercent(id, state.items[id]?.level);
}

function stat(id, level = state.levels[id], previewItem) {
  const {base, step, gearType, max} = upgradeById[id];
  const value = base + step * clamp(level, 0, max);
  if (!gearType) return value;
  const percent = gearBonus(previewItem ?? state.equipped[gearType]);
  return Math.round(value * (100 + percent) / 100);
}

function combatPower(attack = stat('attack'), critDamage = stat('critDamage')) {
  return Math.round(attack * critDamage * COMBAT_POWER_MULTIPLIER / 100);
}

function upgradeCost(def, level) {
  if (!level) return def.first;
  return Math.round(def.next * def.factor ** (level - 1));
}

function quote(def) {
  const level = state.levels[def.id];
  const limit = Math.min(batch, def.max - level);
  let cost = 0;
  let quantity = 0;
  while (quantity < limit) {
    const nextCost = cost + upgradeCost(def, level + quantity);
    if (batch === Infinity && !(Number.isFinite(nextCost) && nextCost <= state.gold)) break;
    cost = nextCost;
    quantity++;
  }
  return {cost, quantity, affordable:quantity > 0 && Number.isFinite(cost) && cost <= state.gold};
}

function awardLoot(enemy, kills = 1) {
  // Accumulate fractional gold so a small bonus also applies to single kills.
  const hundredths = kills * enemy.gold * stat('goldGain') + state.goldRemainder;
  const gold = Math.floor(hundredths / 100);
  state.goldRemainder = hundredths % 100;
  const minimum = Math.ceil(enemy.gold / 5);
  const maximum = Math.floor(enemy.gold / 4);
  const stones = minimum === maximum ? kills * minimum : kills === 1
    ? minimum + Math.floor(Math.random() * (maximum - minimum + 1))
    : Math.floor(kills * (minimum + maximum) / 2);
  state.gold += gold;
  state.stones += stones;
  if (!enemy.boss) rechargeKeys(state, kills);
  return {gold, stones};
}

function criticalDamage(attack) {
  return Math.round(attack * stat('critDamage') / 100);
}

function underlineDamage(hit) {
  return UNDERLINE_BONUS_DAMAGE + Math.round(hit * state.underlineLevel * UNDERLINE_PERCENT / 100);
}

// Only rely on critical hits for survival once the chance is 100%.
function clearTime(enemy) {
  const attack = stat('attack');
  const guaranteed = stat('critChance') === 100 ? criticalDamage(attack) : attack;
  const seconds = Math.ceil(enemy.hp / guaranteed) / stat('speed');
  const hitsTaken = Math.ceil(seconds * MONSTER_SPEED - EPSILON) - 1;
  return hitsTaken * enemy.attack < stat('health') ? seconds : Infinity;
}

function farmingStage() {
  let index = Math.min(state.best, state.retreat?.stage ?? state.best);
  while (index >= 0 && (stages[index].boss || !Number.isFinite(clearTime(stages[index])))) index--;
  return index;
}

function applyOffline() {
  const seconds = clamp((Date.now() - state.savedAt) / 1000, 0, OFFLINE_LIMIT);
  if (seconds < 30 || state.best < 0) return null;
  const farm = stages[farmingStage()];
  if (!farm) return null;
  const attack = stat('attack');
  const averageHit = attack + (criticalDamage(attack) - attack) * stat('critChance') / 100;
  const averageDamage = averageHit + (state.best >= FIRST_EXAM ? underlineDamage(averageHit) / 10 : 0);
  const killTime = Math.ceil(farm.hp / averageDamage) / stat('speed');
  const kills = Math.floor(seconds / (killTime + RESPAWN_TIME));
  if (!kills) return null;
  state.offlineKills += kills;
  return {seconds, ...awardLoot(farm, kills)};
}

function huntStage() {
  if (state.retreat) return state.retreat.stage;
  return stages[state.stage].boss ? previousHunt(state.stage) : state.stage;
}

function startEncounter(enemy = stages[huntStage()]) {
  if (enemy.boss && (!bossReady() || enemy.index !== state.stage || encounter?.enemy.dungeon)) return;
  encounter = {
    enemy, hp:enemy.hp, playerHp:stat('health'), damageTaken:0, elapsed:0,
    timeLimit:enemy.dungeon ? DUNGEON_TIME : enemy.boss ? BOSS_TIME : 0,
    stageIndex:enemy.index, recovering:false,
    nextStrike:1 / stat('speed'), nextEnemyStrike:1 / MONSTER_SPEED, respawn:0, split:false
  };
  motion.reset();
  const arena = elements.arena;
  arena.dataset.theme = enemy.dungeon ? enemy.sprite : enemy.unit.theme;
  arena.classList.toggle('dungeon-arena', Boolean(enemy.dungeon));
  arena.classList.toggle('english', enemy.sprite === 'bat-green');
  arena.classList.toggle('boss-arena', enemy.boss);
  if (enemy.dungeon || (enemy.index === state.stage && state.stageKills === 0)) restartAnimation(arena.querySelector('.character.player'), 'arrival');
  const crown = arena.querySelector('.crown');
  crown.className = 'crown';
  for (const letter of crown.children) {
    letter.textContent = {korean:'ㄱ', english:'A', math:'×', computing:'{}'}[enemy.unit.theme];
  }
  elements.foe.className = 'actor';
  elements['foe-sprite'].src = 'assets/' + enemy.sprite + '.webp';
  elements.jamo.textContent = enemy.mark;
  elements['enemy-name'].textContent = enemy.name;
  elements['enemy-attack'].textContent = '공격 ' + displayNumber(enemy.attack);
  elements.player.classList.remove('down');
  renderBattle();
  if (activeTab === 'dungeon') renderPanel();
}

function restartAnimation(element, className) {
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

function showEffect(text, style) {
  const effect = document.createElement('span');
  effect.className = 'effect ' + style;
  effect.textContent = text;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    elements.effects.querySelector('.' + style.split(' ')[0])?.remove();
    setTimeout(() => effect.remove(), 650);
  } else {
    effect.addEventListener('animationend', () => effect.remove(), {once:true});
    effect.addEventListener('animationcancel', () => effect.remove(), {once:true});
  }
  elements.effects.append(effect);
  return effect;
}

function sound(type) {
  if (!state.sound) return;
  try {
    audio ||= new AudioContext();
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    const oscillator = audio.createOscillator();
    const volume = audio.createGain();
    const start = audio.currentTime;
    const tone = {hit:[235,110,.08], gold:[470,770,.12], upgrade:[440,880,.2], boss:[210,440,.24]};
    const [from,to,duration] = tone[type];
    oscillator.type = type === 'hit' ? 'triangle' : 'sine';
    oscillator.frequency.setValueAtTime(from,start);
    oscillator.frequency.exponentialRampToValueAtTime(to,start+duration);
    volume.gain.setValueAtTime(.045,start);
    volume.gain.exponentialRampToValueAtTime(.001,start+duration);
    oscillator.connect(volume).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start+duration);
  } catch {
    // Combat works even in browsers with audio disabled.
  }
}

function playerStrike() {
  const skill = state.best >= FIRST_EXAM && ++skillStrikes % 10 === 0;
  const chance = stat('critChance');
  const critical = chance === 100 || (chance > 0 && Math.random() * 100 < chance);
  const attack = stat('attack');
  const hit = critical ? criticalDamage(attack) : attack;
  const damage = hit + (skill ? underlineDamage(hit) : 0);
  encounter.hp = Math.max(0, encounter.hp - damage);
  motion.impact(critical, skill, encounter.hp === 0, encounter.enemy);
  const effect = critical ? ['치명 ', 'critical'] : skill ? ['밑줄 ', 'bonus'] : ['', ''];
  showEffect(effect[0] + displayNumber(damage), 'damage ' + effect[1]);
  if (encounter.hp === 0) {
    killEnemy();
    return;
  }
  sound('hit');
  if (encounter.enemy.boss && !encounter.split && encounter.hp <= encounter.enemy.hp / 2) {
    encounter.split = true;
    elements.arena.querySelector('.crown').classList.add('split');
  }
}

function killEnemy() {
  const defeated = encounter.enemy;
  if (encounter.respawn || (defeated.boss && defeated.index <= state.best)) return;
  encounter.respawn = RESPAWN_TIME;
  elements.foe.classList.add('defeat');
  if (defeated.dungeon) {
    clearDungeon(defeated);
    return;
  }
  state.kills++;
  const loot = awardLoot(defeated);
  const drops = showEffect('', 'coin');
  drops.innerHTML = image('tile_coin') + '+' + displayNumber(loot.gold) + stoneIcon + '<b>+' + displayNumber(loot.stones) + '</b>';

  if (defeated.boss) {
    state.bossKills++;
    state.gems += defeated.gems;
    advanceCampaign(defeated.index);
    const next = stages[state.stage].unit;
    const message = state.finished ? '컴퓨터공학과 1학년 수료' : next.school.name + ' · ' + next.title + ' 개방';
    notify(defeated.name + ' 격파 · ' + message + ' · 보석 +' + defeated.gems);
    sound('boss');
    if (defeated.index === FIRST_EXAM && elements.dialog.open && elements.dialog.querySelector('.skill-info')) showSkillInfo();
    if (defeated.index === FIRST_EXAM && activeTab === 'hunt' && !elements.dialog.open) {
      showDialog('국어 단원 통과!', '<p>보석 <b>' + defeated.gems + '개</b>와 강화석 <b>' + fmt(loot.stones) + '개</b>를 얻었어.</p><p><b>밑줄 긋기</b>를 배웠어. 10번째 공격에 추가 피해를 줘.</p><button class="primary" data-action="open-draw">장비 뽑기 ' + icon('arrow-right') + '</button>');
    }
  } else {
    sound('gold');
    if (state.retreat) {
      state.retreat.kills++;
      if (state.retreat.kills === KILL_TARGET) {
        const next = nextHuntOrExam(state.retreat.stage, state.stage);
        state.retreat = next < state.stage ? {stage:next, kills:0} : null;
        notify(stageCode(next) + (stages[next].boss ? ' 시험 보스에 도전할 수 있어.' : '에 다시 도전해.'));
      }
    } else if (defeated.index === state.stage && !state.finished) {
      state.stageKills++;
      if (state.stageKills === KILL_TARGET) {
        advanceCampaign(defeated.index);
        if (stages[state.stage].boss) notify(stageCode(state.stage) + ' 시험 보스가 열렸어.');
      }
    }
  }
  refresh();
  persist();
}

function advanceCampaign(index) {
  state.best = index;
  state.finished = index === LAST_STAGE;
  state.stage = Math.min(index + 1, LAST_STAGE);
  state.stageKills = 0;
}

function failChallenge(reason) {
  const {hp:remaining, enemy} = encounter;
  startEncounter();
  if (enemy.dungeon) {
    notify(enemy.dungeon.name + ' · ' + reason + ' · 열쇠 보존');
  } else {
    notify(reason + ' · 보스 체력 ' + fmt(remaining) + ' / ' + fmt(enemy.hp) + ' · 사냥터로 복귀');
  }
}

function monsterStrike() {
  const {enemy} = encounter;
  encounter.damageTaken += enemy.attack;
  encounter.playerHp = Math.max(0, stat('health') - encounter.damageTaken);
  showEffect('-' + displayNumber(enemy.attack), 'hurt');
  // Do not pull a recoiling enemy back through the player's swing on simultaneous hits.
  restartAnimation(elements.player.querySelector('.hero'), 'hurt');
  if (!elements.player.classList.contains('swinging')) {
    restartAnimation(elements['foe-sprite'], 'counter');
  }
  if (enemy.boss) restartAnimation(elements.arena.querySelector('.crown'), 'stomp');
  if (encounter.playerHp > 0) return;
  if (encounter.timeLimit) {
    failChallenge('체력 소진');
    return;
  }
  if (encounter.stageIndex > 0 || state.retreat) {
    state.retreat = {stage:previousHunt(encounter.stageIndex), kills:0};
    notify(stageCode(state.retreat.stage) + '로 후퇴 · 5마리를 잡으면 다시 도전해.');
  } else {
    notify('1-1에서 다시 일어나.');
  }
  encounter.recovering = true;
  encounter.respawn = 1.6;
  motion.reset();
  elements.player.classList.add('down');
  renderBattle();
  if (activeTab === 'dungeon') renderPanel();
  persist();
}

function tick() {
  const now = performance.now();
  const delta = Math.min((now - previous) / 1000, 0.25);
  previous = now;
  if (paused || tabHidden || !encounter) return;
  if (encounter.respawn > 0) {
    encounter.respawn -= delta;
    if (encounter.respawn <= EPSILON) startEncounter();
    return;
  }

  encounter.elapsed += delta;
  // Resolve attacks in time order even if both timers expire during one frame.
  const until = encounter.timeLimit ? Math.min(encounter.timeLimit, encounter.elapsed) : encounter.elapsed;
  while (Math.min(encounter.nextStrike, encounter.nextEnemyStrike) <= until + EPSILON) {
    if (encounter.nextStrike <= encounter.nextEnemyStrike + EPSILON) {
      encounter.nextStrike += 1 / stat('speed');
      playerStrike();
      if (encounter.respawn > 0) return;
    } else {
      encounter.nextEnemyStrike += 1 / MONSTER_SPEED;
      const current = encounter;
      monsterStrike();
      if (encounter !== current || encounter.recovering) return;
    }
  }
  if (encounter.timeLimit && encounter.elapsed + EPSILON >= encounter.timeLimit) {
    failChallenge('시간 종료');
    return;
  }
  const untilStrike = encounter.nextStrike - encounter.elapsed;
  if (untilStrike <= .16 && (!encounter.timeLimit || encounter.nextStrike <= encounter.timeLimit + EPSILON)) {
    motion.prepare(untilStrike);
  }
  renderVitals();
}

function renderVitals() {
  const enemy = encounter.enemy;
  elements['enemy-hp'].style.width = (100 * encounter.hp / enemy.hp) + '%';
  elements['enemy-hp-text'].textContent = displayNumber(encounter.hp) + ' / ' + displayNumber(enemy.hp);
  elements['player-hp'].firstElementChild.style.width = (100 * encounter.playerHp / stat('health')) + '%';
  elements['player-name'].textContent = '신붕이 ' + displayNumber(encounter.playerHp) + ' / ' + displayNumber(stat('health'));
  if (encounter.timeLimit && !encounter.respawn) {
    const seconds = Math.max(0, Math.ceil(encounter.timeLimit - encounter.elapsed));
    elements['stage-count'].textContent = seconds + '초';
    elements['stage-progress'].setAttribute('aria-valuenow', seconds);
  }
}

function stageCode(index) {
  return stages[index].code;
}

function bossReady() {
  return stages[state.stage].boss && state.stage > state.best && !state.retreat;
}

function renderBattle() {
  const {recovering, enemy, timeLimit} = encounter;
  const dungeon = enemy.dungeon;
  const retreat = state.retreat;
  const inBossBattle = enemy.boss && !encounter.respawn;
  const timed = inBossBattle || Boolean(dungeon);
  const index = recovering || timed ? encounter.stageIndex : huntStage();
  const stage = stages[index];
  const unit = stage.unit;
  const exam = stages[stages[state.stage].unit.index * STAGES_PER_UNIT + FIRST_EXAM];
  const ready = bossReady();
  const kills = retreat?.kills ?? state.stageKills;
  const stageLabel = dungeon ? '던전' : '스테이지';
  elements['stage-label'].textContent = stageLabel;
  elements['subject-title'].textContent = dungeon ? dungeon.name : unit.title + (inBossBattle ? ' 시험' : '');
  elements['subject-breadcrumb'].textContent = dungeon ? dungeon.rewardName : unit.school.short + ' · ' + unit.subject;
  elements['stage-name'].textContent = stage.code;
  elements['stage-name'].setAttribute('aria-label', stageLabel + ' ' + stage.code);
  elements.status.className = 'status' + (paused ? ' paused' : timed ? ' boss' : '');
  elements.status.lastElementChild.textContent = paused ? '일시정지' : recovering ? '부활 중' :
    dungeon ? '던전 전투' : retreat ? '반복 사냥' : inBossBattle ? '보스전' : '자동 사냥';

  const showKills = !timed && (Boolean(retreat) || !stages[state.stage].boss);
  elements['stage-count'].textContent = showKills ? kills + ' / ' + KILL_TARGET : '';
  elements['stage-progress'].hidden = !showKills && (!timed || Boolean(encounter.respawn));
  elements['stage-progress'].setAttribute('aria-label', timed ? '남은 전투 시간(초)' :
    retreat ? '재도전 준비 처치 수' : '스테이지 처치 수');
  elements['stage-progress'].setAttribute('aria-valuemax', timed ? timeLimit : KILL_TARGET);
  elements['stage-progress'].setAttribute('aria-valuenow', timed ? timeLimit : kills);
  elements.segments.hidden = timed;
  Array.from(elements.segments.children).forEach((segment, index) => {
    segment.classList.toggle('done', index < kills);
  });

  const bossButton = elements['boss-button'];
  bossButton.disabled = !ready || Boolean(timeLimit) || paused || recovering;
  bossButton.textContent = timed ? '전투 중' : state.finished ? '완료' : ready ? '도전' : '잠김';
  bossButton.setAttribute('aria-label', state.finished ? '시험 보스 격파 완료' : '시험 보스 도전');
  elements['exam-name'].textContent = exam.name;
  elements['exam-image'].src = 'assets/' + exam.sprite + '.webp';
  elements['exam-mark'].textContent = exam.mark;
  elements['exam-state'].textContent = inBossBattle ? '20초 안에 처치' :
    state.finished ? '최초 격파 완료' :
      ready ? '체력 ' + displayNumber(exam.hp) + ' · 공격 ' + displayNumber(exam.attack) + ' · 보석 ' + exam.gems :
        stageCode(previousHunt(exam.index)) + ' 통과 시 개방';
  const retry = retreat ? stageCode(nextHuntOrExam(retreat.stage, state.stage)) : '';
  elements['battle-caption'].textContent = dungeon && encounter.respawn ? '던전 클리어' : timed ? '남은 시간' :
    retreat ? (recovering ? stageCode(retreat.stage) + '로 후퇴' : retry + ' 재도전') :
    ready ? exam.code + ' 시험 개방' :
    state.finished ? '대학 1학년 복습 중' : '다음 스테이지';
  elements.pause.textContent = paused ? '전투 다시 시작' : '전투 일시정지';
  elements.arena.classList.toggle('is-paused',paused);
  renderVitals();
}

function questStatus(quest) {
  const repeat = Boolean(quest.claims);
  const pending = repeat ? Math.max(0, quest.progress(state) - state[quest.claims] * quest.goal) : quest.progress(state);
  const cycles = repeat ? Math.floor(pending / quest.goal) : Number(pending >= quest.goal);
  return {...quest, progress:Math.min(quest.goal, pending), cycles};
}

function questStatuses() {
  const growth = growthQuests.filter(quest => !state.claimed.includes(quest.id)).map(questStatus);
  const repeat = repeatUnlocked() ? repeatQuests.map(questStatus) : [];
  return {growth, repeat};
}

function repeatUnlocked() {
  return state.best >= 1 || state.huntClaims > 0;
}

function questRow(quest) {
  const {id, name, goal, reward, progress, cycles} = quest;
  const prize = image('tile_gem') + '+' + fmt(reward * (cycles || 1));
  const claim = cycles
    ? `<button class="quest-claim" data-action="claim" data-id="${id}" aria-label="${name} 보상 받기">${prize} 받기</button>`
    : `<span class="quest-reward">${prize}</span>`;
  const count = id === 'boss-repeat' && state.finished && cycles === 0
    ? '격파 완료'
    : cycles > 1 ? fmt(cycles) + '회 완료' : fmt(progress) + ' / ' + fmt(goal);
  return `<div class="quest${cycles ? ' ready' : ''}">
    <span class="quest-check" aria-hidden="true">${cycles ? icon('check') : ''}</span>
    <div class="quest-copy"><b>${name}</b>
      <div class="quest-meta"><span class="track"><i style="width:${100 * progress / goal}%"></i></span><span>${count}</span></div>
    </div>${claim}
  </div>`;
}

function renderQuests() {
  const {growth, repeat} = questStatuses();
  const readyGrowth = growth.filter(quest => quest.cycles > 0);
  const readyRepeat = repeat.filter(quest => quest.cycles > 0);
  const gems = [...readyGrowth, ...readyRepeat]
    .reduce((total, quest) => total + quest.reward * quest.cycles, 0);
  const gemTotal = elements['quest-gem-total'];
  const claimAll = elements['quest-claim-all'];
  if (!gems && document.activeElement === claimAll) {
    elements['quest-' + questTab].focus({preventScroll:true});
  }
  claimAll.disabled = gems === 0;
  gemTotal.hidden = gems === 0;
  gemTotal.querySelector('b').textContent = '+' + fmt(gems);
  elements['quest-dot'].hidden = !readyGrowth.length && !readyRepeat.length;
  elements['quest-summary'].textContent = questTab === 'growth'
    ? (growthQuests.length - growth.length) + ' / ' + growthQuests.length
    : repeat.length ? '방치 보상 포함' : '';
  for (const [id, count] of [['growth',readyGrowth.length], ['repeat',readyRepeat.length]]) {
    const button = elements['quest-' + id];
    button.setAttribute('aria-pressed', String(questTab === id));
    const dot = button.querySelector('i');
    dot.hidden = !count;
    dot.textContent = count;
  }
  let markup;
  if (questTab === 'repeat') {
    markup = repeat.length ? repeat.map(questRow).join('') : '<p class="quest-empty">스테이지 1-2를 클리어하면 열려.</p>';
  } else {
    const upcoming = [...readyGrowth, ...growth.filter(quest => !quest.cycles)].slice(0, 3);
    markup = upcoming.length ? upcoming.map(questRow).join('') : '<p class="quest-empty">현재 성장 퀘스트를 모두 완료했어.</p>';
  }
  if (markup !== lastQuestMarkup) {
    const list = elements['quest-list'];
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    list.innerHTML = markup;
    if (focused) {
      const next = [...list.querySelectorAll('button')].find(button => button.dataset.id === focused);
      (next || elements['quest-' + questTab]).focus({preventScroll:true});
    }
    lastQuestMarkup = markup;
  }
}

function renderCourses() {
  const groups = schools.map(school => {
    const rows = units.filter(unit => unit.school === school).map(unit => {
      const index = unit.index * STAGES_PER_UNIT;
      const end = index + STAGES_PER_UNIT - 1;
      const completed = clamp(state.best - index + 1, 0, STAGES_PER_UNIT);
      const complete = completed === STAGES_PER_UNIT;
      const current = state.stage >= index && state.stage <= end && !complete;
      const symbol = {korean:'ㄱ', english:'Aa', math:'×', computing:'{}'}[unit.theme];
      const tag = complete ? '완료' : current ? completed + ' / ' + STAGES_PER_UNIT : icon('lock');
      return `<div class="road-row ${complete ? 'complete' : current ? 'active' : 'locked'}">
        <span class="road-icon">${symbol}</span><div><b>${unit.subject}</b><small>${unit.title} · ${stages[index].code}~${stages[end].code}</small></div>
        <span class="road-tag"${!complete && !current ? ' aria-label="잠김"' : ''}>${tag}</span>
      </div>`;
    }).join('');
    return `<section class="course-school"><div class="course-school-heading">
      <h3>${school.name}</h3>
    </div><div class="course-list">${rows}</div></section>`;
  }).join('');
  return '<div class="panel-heading"><h2>학습 여정</h2></div>' + groups +
    '<section class="course-school"><div class="course-school-heading"><h3>컴퓨터공학과</h3><small>추후 개방</small></div><div class="course-list">' +
    [2,3,4].map(grade => '<div class="road-row locked"><span class="road-icon">{}</span><b>대학교 ' + grade + '학년</b><span class="road-tag" aria-label="잠김">' + icon('lock') + '</span></div>').join('') +
    '</div></section><div class="course-skill"><div><h3>과목 스킬 · 밑줄 긋기 +' + state.underlineLevel + '</h3><p>' +
    (state.best >= FIRST_EXAM ? '10번째 타격마다 ' + underlineEffect(state.underlineLevel) : '쌍받침 대왕을 이기면 개방') +
    '</p></div><button class="secondary" data-action="skill-info">스킬 강화</button></div>';
}

function statText(def, level) {
  const value = stat(def.id, level);
  if (def.gearType) return displayNumber(value);
  return def.id === 'speed' ? value.toFixed(1) + def.unit : fmt(value) + (def.unit ?? '');
}

function powerChangeText(change) {
  return '전투력 ' + (change < 0 ? '−' : '+') + formatPower(Math.abs(change));
}

function powerNotice(previous) {
  const change = combatPower() - previous;
  return change ? ' · ' + powerChangeText(change) : '';
}

function renderGrowth() {
  const batches = [[1,'×1'],[10,'×10'],[Infinity,'최대']];
  const power = combatPower();
  return '<div class="panel-heading"><h2>능력치 강화</h2><div class="batch" aria-label="강화 수량">' +
    batches.map(([size,label]) => '<button class="' + (batch === size ? 'active' : '') + '" aria-pressed="' + (batch === size) +
      '" data-action="batch" data-id="' + size + '">' + label + '</button>').join('') +
    '</div></div><div class="stat-list">' + upgrades.map((def) => {
      const level = state.levels[def.id];
      const {cost,quantity,affordable} = quote(def);
      const preview = Math.min(def.max, level + (quantity || 1));
      const capped = level === def.max;
      const levelText = 'Lv. ' + level + (Number.isFinite(def.max) ? ' / ' + def.max : '');
      const price = capped ? 0 : cost || upgradeCost(def,level);
      const priceText = displayNumber(price);
      const description = capped ? def.name + ' 최대 레벨' : def.name + ' ' + (quantity || 1) + '회 강화 · ' + fmt(price) + ' 골드';
      let powerPreview = '';
      if (!capped && (def.id === 'attack' || def.id === 'critDamage')) {
        const nextPower = def.id === 'attack'
          ? combatPower(stat('attack', preview))
          : combatPower(stat('attack'), stat('critDamage', preview));
        powerPreview = '<small class="power-preview">' + powerChangeText(nextPower - power) + '</small>';
      }
      return '<div class="stat-row"><span class="stat-icon ' + def.id + '">' + image(def.art) +
        '</span><div><b>' + def.name + '</b><small>' + levelText + '</small></div><span class="stat-value">' +
        '<span class="stat-amount">' + statText(def,level) + (level < def.max ? ' <em>→ ' + statText(def,preview) + '</em>' : '') + '</span>' +
        powerPreview + '</span><button class="cost" data-action="upgrade" data-id="' + def.id + '" aria-label="' + description +
        '" title="' + description + '" ' + (affordable ? '' : 'disabled') + '>' + (capped ? '최대' : image('tile_coin') + priceText) + '</button></div>';
    }).join('') + '</div>';
}

function typeButtons(action, selected) {
  return '<div class="type-picker" aria-label="장비 종류">' + Object.entries(equipmentTypes).map(([id,type]) =>
    '<button class="' + (selected === id ? 'active' : '') + '" aria-pressed="' + (selected === id) +
    '" data-action="' + action + '" data-id="' + id + '">' + icon(type.icon) + type.label + '</button>'
  ).join('') + '</div>';
}

function gearImage(item) {
  return '<img src="assets/' + item.sprite + '.png" data-ink="' + (item.color || '') + '" alt="">';
}

function itemArt(item) {
  return '<span class="item-thumb rank-' + (item.rank ?? 0) + '">' + gearImage(item) + '</span>';
}

function gearSummary(type) {
  const id = state.equipped[type];
  const data = equipmentTypes[type];
  if (!id) {
    return `<div class="gear-summary empty">
      <span class="item-thumb empty">${icon(data.icon)}</span>
      <span>착용 중인 교복 없음</span>
      <b>${data.stat} +0%</b>
    </div>`;
  }

  const entry = gear[id];
  return `<button class="gear-summary" data-action="inspect" data-id="${id}"
      aria-expanded="${inspectedId === id}" aria-label="${entry.name} 장착 정보">
    ${itemArt(entry)}
    <span class="gear-summary-name">
      <small>장착 중 · Lv. ${state.items[id].level}</small>
      <strong>${entry.name}</strong>
    </span>
    <b>${data.stat} ${bonusText(gearBonus(id))}</b>
    ${icon('chevron-right')}
  </button>`;
}

function gearTile(id) {
  const entry = gear[id];
  const item = state.items[id];
  const worn = state.equipped[entry.type] === id;
  const status = worn ? '장착 중' : item ? '보유' : '미보유';
  const marker = worn ? icon('check') : item ? 'Lv. ' + item.level : status;
  const ready = canFuse(state.items, id, state.draws);
  const count = item?.count ? `<span class="extra-copies ${ready ? 'ready' : ''}">${ready ? '↑ ' : ''}+${fmt(item.count)}</span>` : '';

  return `<button class="gear-tile ${item ? 'owned' : 'missing'} ${worn ? 'worn' : ''}"
      data-action="inspect" data-id="${id}" aria-label="${entry.name} · ${status}${ready ? ' · 합성 가능' : ''}"
      aria-expanded="${inspectedId === id}">
    <span class="tile-art">
      ${gearImage(entry)}
      <span class="tile-marker" aria-hidden="true">${marker}</span>${count}
    </span>
    <span class="tile-name">${entry.name}</span>
  </button>`;
}

function unlockHint(rank) {
  const required = unlockLevels[rank];
  if (required < 0) return '획득처 미정';
  if (currentDrawLevel() >= required) return '';
  return '뽑기 누적 ' + fmt(drawLevels[required].count) + '회';
}

function fusionRow(id) {
  const next = gear[gear[id].nextId];
  const copies = fmt(state.items[id].count);
  if (!next) return `<div class="fusion-row"><span>중복 ${copies}개</span><b>최종 단계</b></div>`;
  const ready = canFuse(state.items, id, state.draws);
  return `<div class="fusion-row">
    <span class="copy-count ${ready ? 'ready' : ''}">중복 <b>${copies} / ${COPIES_PER_FUSION}</b></span>
    ${icon('arrow-right')}
    <span class="fusion-target rank-${next.rank}">${itemArt(next)}<span>${next.name}<small>${unlockHint(next.rank)}</small></span></span>
    <button class="primary" data-action="fuse" data-id="${id}" ${ready ? '' : 'disabled'}>합성</button>
  </div>`;
}

function gearDetails(id) {
  const entry = gear[id];
  const type = equipmentTypes[entry.type];
  const item = state.items[id];
  const worn = state.equipped[entry.type] === id;
  const level = item?.level ?? 1;
  const status = worn ? '장착 중' : item ? '보유' : '미보유';
  const current = stat(type.attribute);
  const preview = stat(type.attribute, state.levels[type.attribute], id);
  const comparison = worn
    ? `현재 ${type.stat} ${displayNumber(current)}`
    : `장착 시 ${type.stat} ${displayNumber(current)} → ${displayNumber(preview)}`;
  const powerChange = entry.type === 'weapon' && !worn ? combatPower(preview) - combatPower(current) : 0;

  const controls = [];
  if (item && !worn) {
    controls.push(`<button class="primary" data-action="equip" data-id="${id}">장착</button>`);
  }
  if (worn && entry.type === 'weapon' && id !== 'starter') {
    controls.push('<button class="secondary" data-action="equip" data-id="starter">낡은 연필로 교체</button>');
  }
  const upgradable = item && id !== 'starter';
  if (upgradable && level >= MAX_EQUIPMENT_LEVEL) {
    controls.push('<button class="secondary" disabled>최대 강화</button>');
  } else if (upgradable) {
    const next = equipmentPercent(id, level + 1);
    const cost = refinementCost(id, level);
    controls.push(`<button class="secondary refine-button" data-action="refine" data-id="${id}"
        ${state.stones < cost ? 'disabled' : ''}>
      강화 → ${bonusText(next)} <span class="stone-price" title="${fmt(cost)} 강화석">${stoneIcon}${displayNumber(cost)}</span>
    </button>`);
  }

  return `<section class="gear-details rank-${entry.rank ?? 0}" aria-label="${entry.name} 상세 정보">
    <div class="detail-content">
      ${itemArt(entry)}
      <div class="detail-copy">
        <small>${ranks[entry.rank] ?? '기본'} · Lv. ${level}${id === 'starter' ? '' : ' / ' + MAX_EQUIPMENT_LEVEL} · ${status}</small>
        <h3>${entry.name}</h3>
        <div class="detail-values">
          <b>${type.stat} ${bonusText(gearBonus(id))}</b>
          <span>${comparison}</span>
        </div>
        ${powerChange ? `<small class="power-preview${powerChange < 0 ? ' power-loss' : ''}">${powerChangeText(powerChange)}</small>` : ''}
      </div>
      <button class="icon-button" data-action="inspect" data-id="${id}" aria-label="상세 정보 닫기">${icon('x')}</button>
    </div>
    ${controls.length ? '<div class="gear-actions">' + controls.join('') + '</div>' : ''}
    ${upgradable ? fusionRow(id) : ''}
  </section>`;
}

function renderGear() {
  const catalog = catalogs[inventoryType];
  const ready = gearOrder[inventoryType].some(id => canFuse(state.items, id, state.draws));
  let owned = 0;
  const rows = catalog.names.map((names, rank) => {
    const ids = names.map((_, index) => `${inventoryType}-${rank}-${index}`);
    const count = ids.filter(id => state.items[id]).length;
    const hint = unlockHint(rank);
    owned += count;
    return `<section class="gear-tier rank-${rank}" aria-label="${ranks[rank]}">
      <div class="tier-header">
        <h3>${ranks[rank]}</h3>${hint ? `<small>${hint}</small>` : ''}<span>${count} / ${ids.length}</span>
      </div>
      <div class="tier-items">${ids.map(gearTile).join('')}</div>
      ${ids.includes(inspectedId) ? gearDetails(inspectedId) : ''}
    </section>`;
  }).join('');

  return `<div class="inventory">
    <div class="panel-heading inventory-header">
      <div><h2>장비</h2><small>보유 ${owned} / ${catalog.names.flat().length}</small></div>
      ${typeButtons('inventory-type',inventoryType)}
      <button class="primary fuse-all" data-action="fuse-all" data-id="${inventoryType}"
        title="${equipmentTypes[inventoryType].label} 중복 ${COPIES_PER_FUSION}개씩 합성" ${ready ? '' : 'disabled'}>
        ${icon('sparkles')}일괄 합성
      </button>
    </div>
    ${gearSummary(inventoryType)}
    ${inspectedId === 'starter' ? gearDetails('starter') : ''}
    ${rows}
  </div>`;
}

function inspectGear(id) {
  if (gear[id]?.type !== inventoryType) return;
  const wasOpen = inspectedId === id;
  inspectedId = wasOpen ? null : id;
  renderPanel();
  const tile = elements.panel.querySelector(`.gear-tile[data-id="${id}"]`) ||
    elements.panel.querySelector('.gear-summary');
  tile.focus({preventScroll:true});
  const detail = elements.panel.querySelector('.gear-details');
  const target = detail || tile;
  target.scrollIntoView({block:'nearest'});
}

function renderDraw() {
  const detail = {opening:renderDrawReveal,result:renderDrawReveal,odds:renderDrawOdds,catalog:renderDrawCatalog};
  if (drawView) return detail[drawView.kind]();
  const level = currentDrawLevel();
  const current = drawLevels[level].count;
  const next = drawLevels[level + 1];
  const progress = next ? clamp((state.draws - current) / (next.count - current), 0, 1) : 1;
  const remaining = next ? '다음 레벨까지 ' + fmt(next.count - state.draws) + '회' : '최고 레벨';
  const type = equipmentTypes[selectedPool];
  const lastRank = unlockLevels.findLastIndex(required => required >= 0 && required <= level);
  const available = ranks[lastRank] + '까지 개방';
  return drawViewHeader('장비 뽑기',false) + typeButtons('pool', selectedPool) +
    '<div class="draw-stage"><div class="draw-top"><div><strong>뽑기 Lv. ' + (level + 1) + '</strong><small>누적 ' + fmt(state.draws) + '회 · ' + remaining +
    '</small></div><button class="secondary" data-action="odds">' + icon('chart-no-axes-column') + ' 확률</button></div>' +
    '<span class="track" role="progressbar" aria-label="뽑기 레벨 경험치" aria-valuenow="' + Math.round(100 * progress) + '"><i style="width:' + (100 * progress) + '%"></i></span>' +
    '<div class="draw-art">' + image('gear/chest-closed') + '</div>' +
    '<div class="draw-pool-title"><h2>' + type.label + ' 상자</h2><small>' + available + ' · ' + ((lastRank + 1) * 4) + '종</small></div>' +
    '<div class="draw-actions">' + DRAW_AMOUNTS.map((quantity) => '<button class="primary" data-action="draw" data-id="' + quantity + '" ' +
      (state.gems < DRAW_COST * quantity ? 'disabled' : '') + '>' + quantity + '회 뽑기 <span>' + image('tile_gem') + fmt(DRAW_COST * quantity) + '</span></button>').join('') +
    '</div></div><button class="secondary catalog-button" data-action="catalog">' + icon('book-text') + ' ' + type.label + ' 전체 목록 보기</button>';
}

function renderPanel() {
  elements['hunt-view'].hidden = activeTab !== 'hunt';
  elements.panel.hidden = activeTab === 'hunt';
  if (activeTab === 'hunt') return;
  const focus = document.activeElement;
  const action = elements.panel.contains(focus) && focus.dataset.action;
  const id = focus?.dataset?.id;
  const view = {growth:renderGrowth,gear:renderGear,dungeon:renderDungeons,draw:renderDraw,course:renderCourses};
  const markup = view[activeTab]();
  if (markup === lastPanelMarkup) return;
  elements.panel.innerHTML = markup;
  lastPanelMarkup = markup;
  if (action) {
    const replacement = [...elements.panel.querySelectorAll('[data-action]')].find((button) => button.dataset.action === action && button.dataset.id === id);
    replacement?.focus({preventScroll:true});
  }
}

function displayNumber(value) {
  let shown = value >= 10000 ? compactNumber.format(value) : fmt(value);
  if (value >= 10000 && shown.length > 5) shown = wholeCompactNumber.format(value);
  return shown;
}

function formatPower(value) {
  return value < 100000 ? fmt(value) : displayNumber(value);
}

function renderBalance(element, value) {
  element.textContent = displayNumber(value);
  element.title = fmt(value);
}

function renderCombatPower() {
  const amount = elements['combat-power'];
  const power = combatPower();
  const previous = Number(amount.dataset.value);
  if (power === previous) return;
  amount.dataset.value = power;
  amount.textContent = formatPower(power);
  amount.title = fmt(power);
  if (power > previous) restartAnimation(elements['power-badge'], 'power-up');
}

function refresh() {
  renderBalance(elements.gold,state.gold);
  renderBalance(elements.gems,state.gems);
  renderBalance(elements.stones,state.stones);
  renderCombatPower();
  elements['draw-dot'].hidden = state.gems < DRAW_COST;
  const weapon = gear[state.equipped.weapon];
  motion.equip(weapon);
  elements['battle-weapon'].dataset.ink = weapon.color || '';
  elements.sound.textContent = state.sound ? '소리 끄기' : '소리 켜기';
  renderQuests();
  renderPanel();
  renderBattle();
}

function selectTab(tab, focus = false) {
  if (!tabs.includes(tab)) return;
  if (tab !== activeTab) {
    elements['menu-region'].scrollTop = 0;
    inspectedId = null;
  }
  activeTab = tab;
  if (tab !== 'draw') revealDraw();
  for (const id of tabs) {
    const button = elements['tab-' + id];
    button.classList.toggle('active',tab === id);
    if (tab === id) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  renderPanel();
  if (focus) elements['tab-' + tab].focus({preventScroll:true});
}

function notify(message) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  toastTimer = setTimeout(() => { elements.toast.hidden = true; }, 4600);
}

function showDialog(title, body) {
  elements['dialog-content'].innerHTML = '<div class="dialog-header"><h2 id="dialog-title">' + title +
    '</h2><button class="icon-button" data-action="close" aria-label="닫기">' + icon('x') +
    '</button></div><div class="dialog-body">' + body + '</div>';
  if (!elements.dialog.open) elements.dialog.showModal();
  else elements.dialog.querySelector('button')?.focus({preventScroll:true});
}

function confirmReset() {
  showDialog('데이터 초기화', '<p>스테이지 진행도, 재화, 장비와 강화 기록이 삭제돼. 1-1부터 다시 시작할까?</p>' +
    '<p class="reset-error" role="alert" hidden></p>' +
    '<div class="reset-actions"><button class="secondary" data-action="close" autofocus>취소</button>' +
    '<button class="primary reset-confirm" data-action="reset-confirm">초기화하기</button></div>');
}

function resetSave() {
  // Switch save keys so an older tab can't bring the previous save back.
  try {
    localStorage.setItem(RESET_KEY, crypto.randomUUID());
  } catch {
    const error = elements.dialog.querySelector('.reset-error');
    error.textContent = '브라우저 저장 공간에 접근할 수 없어. 저장 설정을 확인해 줘.';
    error.hidden = false;
    return;
  }
  for (const key of new Set([saveKey, STORAGE_KEY, LEGACY_STORAGE_KEY])) {
    localStorage.removeItem(key);
  }
  location.reload();
}

function creditQuestReward(quest) {
  const reward = quest.reward * quest.cycles;
  state.gems += reward;
  if (quest.claims) state[quest.claims] += quest.cycles;
  else state.claimed.push(quest.id);
  return reward;
}

function finishQuestClaim(reward) {
  persist();
  sound('gold');
  notify('퀘스트 보상 · 보석 +' + fmt(reward));
  refresh();
}

function claimQuest(id) {
  const {growth, repeat} = questStatuses();
  const quest = [...growth, ...repeat].find(entry => entry.id === id && entry.cycles > 0);
  if (quest) finishQuestClaim(creditQuestReward(quest));
}

function claimAllGems() {
  const {growth, repeat} = questStatuses();
  let reward = 0;
  for (const quest of [...growth, ...repeat].filter(quest => quest.cycles > 0)) {
    reward += creditQuestReward(quest);
  }
  if (reward) finishQuestClaim(reward);
}

function buyUpgrade(id) {
  const def = upgradeById[id];
  if (!def) return;
  const {cost,quantity,affordable} = quote(def);
  if (!affordable) return;
  const previousPower = combatPower();
  state.gold -= cost;
  state.levels[id] += quantity;
  if (id === 'health') updatePlayerHealth();
  if (id === 'speed') encounter.nextStrike = Math.min(encounter.nextStrike, encounter.elapsed + 1 / stat('speed'));
  sound('upgrade');
  notify(def.name + ' Lv. ' + state.levels[id] + ' · ' + statText(def, state.levels[id]) + powerNotice(previousPower));
  refresh();
  persist();
}

function drawViewHeader(title, back = true) {
  return '<div class="panel-heading draw-view-heading"><h2 tabindex="-1" id="draw-view-title">' + title +
    '</h2>' + (back ? '<button class="secondary" data-action="draw-back">뽑기로 돌아가기</button>' : '') + '</div>';
}

function renderDrawOdds() {
  const current = currentDrawLevel();
  const level = drawView.level ?? current;
  const {count, odds} = drawLevels[level];
  const buttons = drawLevels.map((_, i) =>
    `<button class="secondary" data-action="odds-level" data-id="${i}" aria-pressed="${level === i}">Lv.${i+1}</button>`
  ).join('');
  return drawViewHeader('등급별 뽑기 확률') + `<div class="draw-detail">
    <div class="odds-switch" aria-label="레벨별 확률">${buttons}</div>
    <p>현재 Lv. ${current+1} · 누적 ${fmt(state.draws)}회 / Lv. ${level+1} · 누적 ${fmt(count)}회</p>
    <div class="odds-list">${ranks.map((rank,i) => {
      const required = unlockLevels[i];
      const lock = required < 0 || required > level;
      const condition = required < 0 ? '획득처 미정' : '뽑기 Lv. ' + (required+1);
      return `<div><b class="rank-text rank-${i}">${rank}</b>
        <span>${lock ? icon('lock') : ''}${condition}</span>
        <strong>${odds[i]}%</strong></div>`;
    }).join('')}</div>
    <p>필기구와 교복의 뽑기 횟수를 합산해 뽑기 레벨을 올려.</p>
    <p>등급별 장비 4종은 확률이 같아. 잠긴 등급은 합성으로도 얻을 수 없어.</p>
  </div>`;
}

function renderDrawCatalog() {
  const type = equipmentTypes[selectedPool];
  const groups = ranks.map((rank,index) => {
    const entries = Object.entries(gear).filter(([,item]) => item.type === selectedPool && item.rank === index);
    return '<section class="catalog-group"><h3 class="rank-text rank-' + index + '">' + rank + ' <small>' + (unlockHint(index) || '개방') + '</small></h3>' +
      entries.map(([id,item]) => '<div class="catalog-row">' + itemArt(item) + '<div><b>' + item.name +
        (state.items[id] ? ' <small>보유</small>' : '') + '</b><small>' + type.stat + ' ' + bonusText(item.percent) + '</small></div></div>').join('') + '</section>';
  }).join('');
  return drawViewHeader(type.label + ' 전체 목록') + '<div class="catalog-list">' + groups + '</div>';
}

function drawResultDetails(id) {
  const entry = gear[id];
  const equipped = state.equipped[entry.type] === id;
  const statName = equipmentTypes[entry.type].stat;
  return `<div class="draw-item-details rank-${entry.rank}">
    <div>
      <b>${entry.name}</b>
      <small>${statName} ${bonusText(gearBonus(id))}</small>
    </div>
    <button class="primary" data-action="equip" data-id="${id}" ${equipped ? 'disabled' : ''}>
      ${equipped ? '장착 중' : '장착'}
    </button>
  </div>`;
}

function renderDrawReveal() {
  const {results, type, previousLevel, selected} = drawView;
  const opening = drawView.kind === 'opening';
  const single = results.length === 1;
  const bulk = results.length >= BULK_DRAW_AMOUNT;
  const scrollable = results.length > BULK_DRAW_AMOUNT;
  const level = currentDrawLevel();
  const title = opening ? equipmentTypes[type].label + ' 상자 열기' : '뽑기 결과';
  const visibleResults = opening && scrollable ? [] : results;
  const cards = visibleResults.map(({id, duplicate}, index) => {
    const entry = gear[id];
    const face = `<span class="draw-card-spin" aria-hidden="true">
      <span class="draw-card-front">
        <span class="draw-card-rank">${ranks[entry.rank]}</span>
        ${gearImage(entry)}
        ${duplicate ? '<span class="draw-card-duplicate">중복</span>' : ''}
      </span>
      ${opening ? '<span class="draw-card-back">' + icon(equipmentTypes[type].icon) + '</span>' : ''}
    </span>`;
    const label = entry.name + ' · ' + ranks[entry.rank] + (duplicate ? ' · 중복' : '');
    const tile = opening || single
      ? `<div class="draw-card" role="img" aria-label="${label}">${face}</div>`
      : `<button class="draw-card" data-action="draw-inspect" data-id="${index}"
        aria-label="${label}" title="${label}" aria-pressed="${selected === index}">${face}</button>`;
    const info = single
      ? (opening ? '' : drawResultDetails(id))
      : bulk ? '' : `<span class="draw-card-name" aria-hidden="true">${entry.name}</span>`;
    const delay = DRAW_CHEST_MS + (bulk ? 0 : index * DRAW_STAGGER_MS);
    return `<div class="result-card rank-${entry.rank}" style="--reveal-delay:${delay}ms">
      ${tile}${info}
    </div>`;
  }).join('');
  const backdrop = opening
    ? `<div class="opening-stage" aria-hidden="true">
      <span class="opening-halo"></span>
      <span class="opening-ripple"></span>
      <div class="opening-chest">${image('gear/chest-closed')}${image('gear/chest-open')}</div>
      <span class="opening-sparks">${'<i></i>'.repeat(8)}</span>
    </div>`
    : '<button class="draw-dismiss" data-action="draw-back" tabindex="-1" aria-label="결과 닫기"></button>';

  const details = !opening && !single && selected !== undefined ? drawResultDetails(results[selected].id) : '';
  const heading = `<div class="panel-heading draw-sequence-heading">
      <h2 tabindex="-1" id="draw-view-title">${title}</h2>
      ${scrollable && !opening ? '<span class="draw-result-count">' + results.length + '개</span>' : ''}
      <button class="secondary" data-action="${opening ? 'reveal' : 'draw-back'}">
        ${opening ? '연출 건너뛰기' : '뽑기로 돌아가기'}
      </button>
    </div>`;

  return `<div class="draw-sequence ${opening ? 'draw-opening' : 'draw-revealed'}${bulk ? ' draw-bulk' : ''}${scrollable ? ' draw-scrollable' : ''}">
    ${scrollable && !opening ? '<div class="draw-results-header">' + heading + details + '</div>' : heading}
    <div class="draw-frame" style="--chest-time:${DRAW_CHEST_MS}ms; --card-time:${DRAW_CARD_MS}ms">
      ${backdrop}
      ${cards ? `<div class="result-grid${single ? ' single' : ''}" ${opening ? 'aria-hidden="true"' : ''}>${cards}</div>` : ''}
    </div>
    ${scrollable ? '' : details}
    ${level > previousLevel ? '<p class="draw-level-up">뽑기 Lv. ' + (level + 1) + ' 달성 · 높은 등급 확률 증가</p>' : ''}
  </div>`;
}

function setDrawView(view) {
  drawView = view;
  if (activeTab !== 'draw') return;
  elements['menu-region'].scrollTop = 0;
  renderPanel();
  elements.panel.querySelector('#draw-view-title')?.focus({preventScroll:true});
}

function revealDraw() {
  if (drawView?.kind !== 'opening') return;
  clearTimeout(drawTimer);
  setDrawView({...drawView,kind:'result'});
  if (activeTab === 'draw' && !document.hidden) sound('boss');
}

function inspectDrawResult(index) {
  if (drawView?.kind !== 'result' || !drawView.results[index]) return;
  const menu = elements['menu-region'];
  const header = elements.panel.querySelector('.draw-results-header');
  const scrollTop = menu.scrollTop;
  const headerHeight = header?.offsetHeight ?? 0;
  drawView.selected = drawView.selected === index ? undefined : index;
  renderPanel();
  if (header) {
    const newHeight = elements.panel.querySelector('.draw-results-header').offsetHeight;
    menu.scrollTop = scrollTop > 0 ? scrollTop + newHeight - headerHeight : 0;
  } else if (drawView.selected !== undefined) {
    elements.panel.querySelector('.draw-item-details')?.scrollIntoView({block:'nearest'});
  }
}

function drawGear(quantity) {
  if (drawView || !DRAW_AMOUNTS.includes(quantity) || state.gems < DRAW_COST * quantity) return;
  const type = selectedPool;
  const previousLevel = currentDrawLevel();
  const results = [];
  for (let i = 0; i < quantity; i++) {
    const id = rollEquipment(type,state.draws);
    const duplicate = !!state.items[id];
    if (duplicate) state.items[id].count++;
    else state.items[id] = {count:0,level:1};
    state.draws++;
    results.push({id,duplicate});
  }
  state.gems -= DRAW_COST * quantity;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setDrawView({kind:reduced ? 'result' : 'opening',results,type,previousLevel});
  refresh();
  persist();
  sound('upgrade');
  if (!reduced) {
    const stagger = quantity >= BULK_DRAW_AMOUNT ? 0 : (quantity - 1) * DRAW_STAGGER_MS;
    const cardTime = quantity > BULK_DRAW_AMOUNT ? 0 : DRAW_CARD_MS;
    const duration = DRAW_CHEST_MS + cardTime + stagger + DRAW_SETTLE_MS;
    drawTimer = setTimeout(revealDraw, duration);
  }
}

function updatePlayerHealth() {
  if (encounter.recovering) return;
  encounter.playerHp = clamp(stat('health') - encounter.damageTaken,1,stat('health'));
}

function equip(id) {
  if (!state.items[id]) return;
  const entry = gear[id];
  const previousPower = combatPower();
  state.equipped[entry.type] = id;
  updatePlayerHealth();
  if (elements.dialog.open) elements.dialog.close();
  inventoryType = entry.type;
  if (activeTab !== 'gear') selectTab('gear',true);
  else inspectedId = null;
  refresh();
  persist();
  sound('upgrade');
  notify(entry.name + ' 장착 · ' + equipmentTypes[entry.type].stat + ' ' + bonusText(gearBonus(id)) + powerNotice(previousPower));
}

function refine(id) {
  const item = state.items[id];
  if (id === 'starter' || !item || item.level >= MAX_EQUIPMENT_LEVEL) return;
  const cost = refinementCost(id, item.level);
  if (state.stones < cost) return;
  const entry = gear[id];
  const previousPower = combatPower();
  state.stones -= cost;
  item.level++;
  updatePlayerHealth();
  sound('upgrade');
  notify(entry.name + ' Lv. ' + item.level + ' · ' + equipmentTypes[entry.type].stat + ' ' + bonusText(gearBonus(id)) + powerNotice(previousPower));
  refresh();
  persist();
}

function fuseEquipment(type, singleId = null) {
  if (activeTab !== 'gear' || type !== inventoryType) return;
  const result = fuseCopies(state.items, type, singleId, state.draws);
  if (!result.total) return;
  persist();
  refresh();
  sound('upgrade');
  for (const id of result.outputs) {
    const tile = elements.panel.querySelector(`.gear-tile[data-id="${id}"] .tile-art`);
    restartAnimation(tile, 'fused');
  }
  if (singleId) {
    notify('합성 완료 · ' + gear[result.outputs[0]].name + ' 1개 획득');
  } else {
    notify(equipmentTypes[type].label + ' 일괄 합성 ' + fmt(result.total) + '회' +
      (result.unlocked ? ' · 새 장비 ' + result.unlocked + '종 획득' : ''));
  }
}

const actions = {
  tab: (id) => selectTab(id),
  'enter-dungeon': enterDungeon,
  'leave-dungeon': leaveDungeon,
  'skill-info': showSkillInfo,
  'upgrade-skill': upgradeSkill,
  batch: (id) => { batch = Number(id); renderPanel(); },
  upgrade: buyUpgrade,
  claim: claimQuest,
  'claim-all': claimAllGems,
  'quest-tab': (id) => { questTab = id; renderQuests(); },
  pool: (id) => { selectedPool = id; renderPanel(); },
  'inventory-type': (id) => {
    inventoryType = id;
    inspectedId = null;
    elements['menu-region'].scrollTop = 0;
    renderPanel();
  },
  inspect: inspectGear,
  draw: (id) => drawGear(Number(id)),
  reveal: revealDraw,
  'odds-level': (id) => setDrawView({kind:'odds',level:Number(id)}),
  'draw-inspect': (id) => inspectDrawResult(Number(id)),
  equip,
  refine,
  fuse: (id) => fuseEquipment(inventoryType, id),
  'fuse-all': (type) => fuseEquipment(type),
  'open-draw': () => { elements.dialog.close(); selectTab('draw', true); },
  'reset-request': confirmReset,
  'reset-confirm': resetSave,
  close: () => elements.dialog.close(),
  'draw-back': () => setDrawView(null),
  odds: () => setDrawView({kind:'odds'}),
  catalog: () => setDrawView({kind:'catalog'}),
  help: () => showDialog('도움말과 에셋 출처', '<p>신붕이는 자동으로 싸워. 골드로 능력치를 올리고, 각 단원에서 14스테이지를 통과하면 <b>시험 보스</b>에 도전할 수 있어.</p>' +
    '<p><b>던전</b> · 마지막으로 통과한 일반 스테이지에 맞춰 적과 보상이 강해져. 수호자를 ' + DUNGEON_TIME + '초 안에 처치하면 해당 던전 열쇠 1개로 보상을 받아. 일반 사냥 ' + HUNTS_PER_KEY + '마리마다 던전별로 열쇠가 1개씩 충전돼. 방치 사냥도 포함하고 각각 ' + MAX_KEYS + '개까지 모을 수 있어.</p>' +
    '<p><b>스킬 강화</b> · 비밀 서고에서 모은 스킬 노트로 밑줄 긋기를 강화해. 1-15 통과 후 던전에서 스킬 강화를 누르면 돼. 치명타가 터지면 그 피해를 기준으로 추가 피해를 계산해.</p>' +
    '<p><b>전투</b> · 모든 적은 1초마다 한 번 공격해. 동시에 공격하면 신붕이가 먼저야. 적을 처치하면 다음 전투에서 체력이 전부 회복돼. 일반 사냥에서 쓰러지면 이전 스테이지에서 부활해. 그곳에서 5마리를 처치하면 자동으로 다시 도전해. 시험 보스는 실패 후 직접 다시 도전해.</p>' +
    '<p><b>장비 강화</b> · 강화석은 적의 기본 골드 보상 중 20~25%만큼 떨어져. 필기구와 교복은 Lv.100까지 강화할 수 있고 매번 초기 보너스의 3%만큼 증가해.</p>' +
    '<p><b>합성</b> · 같은 장비의 중복분 ' + COPIES_PER_FUSION + '개로 다음 칸 장비 1개를 만들어. 네 번째 칸에서는 다음 등급으로 넘어가. 처음 얻은 장비와 강화 레벨은 유지돼.</p>' +
    '<p><b>등급 해금</b> · 뽑기와 합성은 같은 등급 제한을 적용해. 아직 잠긴 등급으로 합성할 때는 중복 장비가 소모되지 않아.</p>' +
    '<p><b>일괄 합성</b> · 선택한 종류 안에서 낮은 단계부터 합성해. 새로 생긴 중복분도 모이면 계속 합성해.</p>' +
    '<p>이 브라우저에 자동 저장돼. 30초 이상 자리를 비우면 완료한 곳 중 현재 이길 수 있는 사냥터에서 최대 8시간의 골드와 강화석을 얻어. 방치 중 처치는 반복 퀘스트에 반영돼.</p>' +
    '<p>소품과 전투 효과 · Kenney <a href="https://kenney.nl/assets/scribble-platformer" target="_blank" rel="noopener">Scribble Platformer</a> 및 <a href="https://kenney.nl/assets/splat-pack" target="_blank" rel="noopener">Splat Pack</a> (<a href="https://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener">CC0</a>). 색상을 조정했어.</p>' +
    '<p>메뉴 아이콘 · <a href="https://kenney.nl/assets/board-game-icons" target="_blank" rel="noopener">Kenney Board Game Icons</a> (CC0), <a href="assets/LUCIDE-LICENSE.txt" target="_blank" rel="noopener">Lucide</a>. 서체 · <a href="assets/OFL-NOTO.txt" target="_blank" rel="noopener">Noto Sans KR · OFL</a>.</p>')
};

document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (button && !button.disabled) actions[button.dataset.action]?.(button.dataset.id);
});



elements.pause.addEventListener('click', () => {
  paused = !paused;
  motion.pause(paused || tabHidden);
  renderBattle();
  if (activeTab === 'dungeon') renderPanel();
});

elements.sound.addEventListener('click', () => {
  state.sound = !state.sound;
  sound('upgrade');
  refresh();
  persist();
});

elements['boss-button'].addEventListener('click', () => {
  if (elements['boss-button'].disabled) return;
  startEncounter(stages[state.stage]);
  sound('boss');
});

function showOfflineReward(reward) {
  if (reward?.gold) {
    const minutes = Math.floor(reward.seconds / 60);
    const time = minutes ? fmt(minutes) + '분' : Math.floor(reward.seconds) + '초';
    notify('복귀 보상 · ' + time + ' · 골드 +' + fmt(reward.gold) + ' · 강화석 +' + fmt(reward.stones));
  }
}

document.addEventListener('visibilitychange', () => {
  tabHidden = document.hidden;
  motion.pause(paused || tabHidden);
  if (tabHidden) {
    persist();
  } else {
    const reward = applyOffline();
    refresh();
    persist();
    showOfflineReward(reward);
  }
});

window.addEventListener('pagehide', () => { if (!tabHidden) persist(); });
window.addEventListener('storage', (event) => {
  if (event.storageArea === localStorage && event.key === RESET_KEY) location.reload();
});

const reward = applyOffline();
startEncounter();
refresh();
persist();
showOfflineReward(reward);
setInterval(tick, 40);
