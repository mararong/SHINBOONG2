'use strict';

const STAGES_PER_UNIT = 15;
const schools = [
  {name:'초등학교', short:'초등', units:[
    {subject:'국어', title:'받침', theme:'korean', enemy:'받침 슬라임', bossName:'쌍받침 대왕', marks:['ㄱ','ㄴ','ㄷ','ㄹ','ㅁ','ㅂ','ㅅ','ㅇ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'],
      hp:[24,850,1750], attack:[3,42,24], gold:[5,20]},
    {subject:'영어', title:'알파벳', theme:'english', enemy:'알파벳 박쥐', bossName:'대문자 수호자', marks:['b · d','p · q','m · n','A · a','Z · z'],
      hp:[925,2300,4550], attack:[45,98,74], gold:[20,65]},
    {subject:'수학', title:'구구단과 도형', theme:'math', enemy:'구구단 슬라임', bossName:'분수 대왕', marks:['×','△','÷','□','½'],
      hp:[2375,7000,13400], attack:[105,230,210], gold:[65,240]}
  ]},
  {name:'중학교', short:'중등', units:[
    {subject:'국어', title:'문장 성분과 독해', theme:'korean', enemy:'문장 성분 슬라임', bossName:'독해 시험 수호자', marks:['주어','서술','목적','수식'],
      hp:[7150,15500,31500], attack:[236,700,900], gold:[350,5000]},
    {subject:'영어', title:'영문법', theme:'english', enemy:'시제 박쥐', bossName:'불규칙 동사 대왕', marks:['past','will','have','been'],
      hp:[16000,35500,76000], attack:[710,1600,2100], gold:[5000,25000]},
    {subject:'수학', title:'방정식과 함수', theme:'math', enemy:'미지수 슬라임', bossName:'연립방정식 수호자', marks:['x','y','f(x)','x²'],
      hp:[37000,71000,142000], attack:[1650,2850,3200], gold:[25000,105000]}
  ]},
  {name:'고등학교', short:'고등', units:[
    {subject:'국어', title:'문학과 비문학', theme:'korean', enemy:'문학 슬라임', bossName:'비문학 시험 수호자', marks:['운율','비유','주제','논지'],
      hp:[73500,145000,295000], attack:[2900,4300,4000], gold:[105000,200000]},
    {subject:'영어', title:'지문 독해', theme:'english', enemy:'빈칸 추론 박쥐', bossName:'빈칸 추론 대왕', marks:['why','thus','which','where'],
      hp:[150000,270000,475000], attack:[4400,6250,3900], gold:[200000,425000]},
    {subject:'수학', title:'미적분과 확률', theme:'math', enemy:'미분 슬라임', bossName:'적분 시험 수호자', marks:['lim','∫','dx','P'],
      hp:[275000,750000,1700000], attack:[6400,9500,8800], gold:[425000,800000]}
  ]},
  {name:'대학교 1학년', short:'대학 1학년', units:[
    {subject:'컴퓨터공학', title:'프로그래밍 입문', theme:'computing', enemy:'반복문 버그', bossName:'스택 오버플로', marks:['if','for','while','fn'],
      hp:[775000,1550000,3200000], attack:[10000,16000,17800], gold:[800000,1080000]},
    {subject:'컴퓨터공학', title:'이산수학', theme:'computing', enemy:'논리 게이트', bossName:'그래프 수호자', marks:['AND','OR','NOT','DFS'],
      hp:[1500000,2350000,4000000], attack:[16200,20500,23200], gold:[1080000,1430000]},
    {subject:'컴퓨터공학', title:'자료구조', theme:'computing', enemy:'배열 버그', bossName:'자료구조 종합 시험', marks:['[]','heap','list','tree'],
      hp:[2450000,3650000,5800000], attack:[20900,24900,23800], gold:[1430000,1800000]}
  ]}
];

const units = schools.flatMap(school =>
  school.units.map(unit => ({...unit, school}))
).map((unit, index) => ({...unit, index}));
const openingHealth = [24,40,65,100,150,210,275,350,425,500,580,670,760,850];
const openingAttack = [3,4,6,9,12,15,18,21,24,27,30,33,38,42];
const stages = units.flatMap(unit => Array.from({length:STAGES_PER_UNIT}, (_, offset) => {
  const unitIndex = unit.index;
  const boss = offset === STAGES_PER_UNIT - 1;
  const fraction = Math.min(1, offset / (STAGES_PER_UNIT - 2));
  const interpolate = ([start, end]) => Math.round(start * (end / start) ** fraction);
  const gold = Math.max(5, 5 * Math.round((boss ? unit.gold[1] * 3 : interpolate(unit.gold)) / 5));
  return {
    index:unitIndex * STAGES_PER_UNIT + offset,
    code:(unitIndex + 1) + '-' + (offset + 1), unit, boss,
    name:boss ? unit.bossName : unit.enemy,
    sprite:unit.theme === 'english' || unit.theme === 'computing' ? 'bat-green' : 'slime-green',
    mark:boss ? unit.marks[0] : unit.marks[offset % unit.marks.length],
    hp:boss ? unit.hp[2] : unitIndex === 0 ? openingHealth[offset] : interpolate(unit.hp),
    attack:boss ? unit.attack[2] : unitIndex === 0 ? openingAttack[offset] : interpolate(unit.attack),
    gold,
    gems:boss ? 100 : 0
  };
}));
const LAST_STAGE = stages.length - 1;
const FIRST_EXAM = STAGES_PER_UNIT - 1;

function previousHunt(index) {
  do { index--; } while (index > 0 && stages[index].boss);
  return Math.max(0, index);
}

function nextHuntOrExam(index, frontier) {
  do { index++; } while (index < frontier && stages[index].boss);
  return index;
}
