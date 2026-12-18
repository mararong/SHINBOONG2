'use strict';

const equipmentTypes = {
  weapon: {label:'필기구', attribute:'attack', stat:'공격력', icon:'pencil'},
  uniform: {label:'교복', attribute:'health', stat:'최대 체력', icon:'shirt'}
};
const ranks = ['일반', '희귀', '초희귀', '영웅', '전설', '신화', '초월', '불멸'];
const DRAW_TICKETS = 100000;
// Percentages by rank for one draw. Ranks with no unlock level are unavailable.
const drawLevels = [
  {count:0,   odds:[92.8,   7.2, 0,   0,   0,   0,   0, 0]},
  {count:30,  odds:[86.6,  12,   1.4, 0,   0,   0,   0, 0]},
  {count:100, odds:[78.6,  18,   3.4, 0,   0,   0,   0, 0]},
  {count:210, odds:[66.5,  24,   8,   1.5, 0,   0,   0, 0]},
  {count:320, odds:[53.4,  29,  14,   3.6, 0,   0,   0, 0]},
  {count:410, odds:[43.4,  29,  18,   8,   1.6, 0,   0, 0]},
  {count:500, odds:[34,    26,  22,  14,   4,   0,   0, 0]},
  {count:555, odds:[23.5,  22,  21,  20,  12,   1.5, 0, 0]},
  {count:650, odds:[16.5,  17,  20,  24,  18,   4.5, 0, 0]}
];
const unlockLevels = ranks.map((_, rank) => drawLevels.findIndex(level => level.odds[rank] > 0));

const weaponBonuses = [
  [50, 55, 60, 65],
  [200, 210, 220, 230],
  [800, 850, 900, 950],
  [2000, 2100, 2200, 2300],
  [7000, 7500, 8000, 8500],
  [20000, 21500, 23000, 24500],
  [150000, 160000, 170000, 180000],
  [1000000, 1100000, 1200000, 1300000]
];

const catalogs = {
  weapon: {
    names:[
      ['나무 연필','삼각 연필','노란 볼펜','수업용 샤프'],
      ['빨간 채점펜','파란 젤펜','제도용 샤프','은색 만년필'],
      ['대나무 연필','유리 잉크펜','육각 정밀 샤프','초록 형광펜'],
      ['별빛 만년필','새벽 젤펜','숲결 색연필','청동 제도 샤프'],
      ['호박석 만년필','금빛 깃펜','태양 볼펜','수정심 샤프'],
      ['은하 연필','오로라 만년필','혜성 샤프','별자리 깃펜'],
      ['성운 연필','성단 볼펜','초신성 샤프','은하수 만년필'],
      ['영원의 연필','불꽃 볼펜','천체 샤프','불멸의 만년필']
    ],
    bonusPercent:weaponBonuses,
    sprites:['pen-pencil','pen-ballpoint','pen-mechanical','pen-fountain'],
    shape:[[0,0,1,2],[1,1,2,3],[0,3,2,1],[3,1,0,2],[3,3,1,2],[0,3,2,3]],
    colors:[
      ['','copper','yellow',''], ['red','blue','navy','silver'],
      ['green','ice','blue','green'], ['navy','ice','green','copper'],
      ['copper','gold','yellow','ice'], ['blue','mint','gold','red'],
      ['mint','ice','navy','silver'], ['gold','red','copper','yellow']
    ]
  },
  uniform: {
    names:[
      ['하복 셔츠','초록 가디건','학교 체육복','기본 블레이저'],
      ['줄무늬 하복','벚꽃 가디건','육상부 체육복','단정한 동복'],
      ['바람결 생활복','자수 가디건','대표팀 체육복','청록 블레이저'],
      ['별무늬 하복','포근한 니트 교복','결승전 체육복','축제 예복'],
      ['금실 하복','월계수 가디건','챔피언 체육복','명예 블레이저'],
      ['은하 생활복','오로라 가디건','혜성 트레이닝복','별자리 예복'],
      ['성운 하복','성단 가디건','초신성 체육복','은하수 블레이저'],
      ['영원의 하복','불꽃 가디건','천체 체육복','불멸의 예복']
    ],
    bonusPercent:weaponBonuses.map(tier => tier.map(percent => percent / 2)),
    sprites:['uniform-polo','uniform-cardigan','uniform-sports','uniform-blazer'],
    colors:[
      ['','','',''], ['navy','rose','red','navy'],
      ['ice','mint','blue','mint'], ['rose','copper','navy','red'],
      ['yellow','gold','gold','copper'], ['blue','ice','mint','gold'],
      ['mint','ice','navy','silver'], ['gold','red','copper','yellow']
    ]
  }
};

const COPIES_PER_FUSION = 4;
const gear = {starter:{name:'낡은 연필', percent:0, type:'weapon', sprite:'item_pencil'}};
const gearOrder = {};
for (const [type, config] of Object.entries(catalogs)) {
  const order = gearOrder[type] = [];
  config.names.forEach((tier, rank) => tier.forEach((name, index) => {
    const id = type + '-' + rank + '-' + index;
    if (order.length) gear[order.at(-1)].nextId = id;
    order.push(id);
    gear[id] = {
      name, type, rank, percent:config.bonusPercent[rank][index], color:config.colors[rank][index],
      sprite:'gear/' + config.sprites[config.shape?.[rank]?.[index] ?? index]
    };
  }));
}

function drawLevel(count) {
  return drawLevels.findLastIndex(entry => count >= entry.count);
}

function rollEquipment(type, count, random = Math.random) {
  const table = drawLevels[drawLevel(count)].odds;
  // Use integer tickets to avoid rounding into a locked rank.
  let ticket = Math.min(DRAW_TICKETS - 1, Math.floor(random() * DRAW_TICKETS));
  const rank = table.findIndex(chance => (ticket -= Math.round(chance * DRAW_TICKETS / 100)) < 0);
  return type + '-' + rank + '-' + Math.floor(random() * 4);
}

const MAX_EQUIPMENT_LEVEL = 100;
const EARLY_REFINEMENT_LIMIT = 50;
const refinementBases = [1, 2, 8, 65, 360, 1800, 8500, 36000];

function equipmentPercent(id, level = 1) {
  if (!id || id === 'starter') return 0;
  const capped = Math.max(1, Math.min(MAX_EQUIPMENT_LEVEL, level));
  return gear[id].percent * (100 + 3 * (capped - 1)) / 100;
}

function refinementCost(id, level) {
  const nextLevel = level + 1;
  const earlySteps = Math.min(nextLevel, EARLY_REFINEMENT_LIMIT) - 2;
  const early = 1 + Math.floor(earlySteps / 8);
  const late = Math.max(0, nextLevel - EARLY_REFINEMENT_LIMIT);
  const final = Math.max(0, nextLevel - 76);
  return refinementBases[gear[id].rank] * (early + Math.ceil(late + 0.45 * late ** 2 + 0.3 * final ** 3));
}

function canFuse(items, id, draws) {
  const target = gear[gear[id]?.nextId];
  if (!target) return false;
  const required = unlockLevels[target.rank];
  return required >= 0 && drawLevel(draws) >= required && items[id]?.count >= COPIES_PER_FUSION;
}

function fuseCopies(items, type, singleId, draws) {
  const result = {total:0, unlocked:0, outputs:[]};
  // 낮은 단계부터 처리하면 새로 생긴 중복분도 같은 순회에서 합성된다.
  for (const id of gearOrder[type]) {
    if (singleId !== null && singleId !== id) continue;
    if (!canFuse(items, id, draws)) continue;
    const target = gear[id].nextId;
    const quantity = singleId === null ? Math.floor(items[id].count / COPIES_PER_FUSION) : 1;
    items[id].count -= quantity * COPIES_PER_FUSION;
    // count에는 처음 보유한 1개를 제외한 중복분만 저장한다.
    if (items[target]) {
      items[target].count += quantity;
    } else {
      items[target] = {level:1, count:quantity - 1};
      result.unlocked++;
    }
    result.total += quantity;
    result.outputs.push(target);
  }
  return result;
}
