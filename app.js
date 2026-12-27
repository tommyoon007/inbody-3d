/* =========================================================
   1. 데이터
   ========================================================= */
import { MOVES, moveArt } from './moves.js?v=78';

const HEIGHT_CM = 176;
const STORE_KEY = 'inbody3d.records.v1';

const state = {
  mode: 'model',
  records: [],
  index: 1,          // currently displayed record (float while morphing)
  playing: false,
  day: null,          // 요일 탭 선택 (null = 오늘)
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function fatMassOf(r) {
  return r.bodyFatMass != null ? r.bodyFatMass : (r.weight * r.bodyFatPct) / 100;
}
function waistOf(r) {
  return r.waistRatio != null ? r.waistRatio : 0.86 + (r.bodyFatPct - 17.5) * 0.0129;
}
function visceralOf(r) {
  return r.visceralFat != null ? r.visceralFat : 7 + (r.bodyFatPct - 17.5) * 0.4;
}
function bmiOf(r) {
  const h = HEIGHT_CM / 100;
  return r.bmi != null ? r.bmi : r.weight / (h * h);
}
function scoreOf(r) {
  if (r.score != null) return r.score;
  // 2026-11-26 실측(68점)을 기준점으로 근육·체지방 변화만큼 추정
  return Math.round(clamp(68 + (r.skeletalMuscle - 34.1) * 1.5 + (29.2 - r.bodyFatPct) * 0.9, 40, 95));
}

function labelOf(r) {
  if (r.goal) return '목표 체형';
  if (r.label) return r.label;
  return '측정';
}

function dateText(r) {
  if (r.goal) return '목표';
  if (!r.date) return '날짜 없음';
  const [y, m, d] = r.date.split('-');
  return `${y}.${m}.${d}`;
}
function shortDate(r) {
  if (r.goal) return '목표';
  if (!r.date) return '—';
  const [, m, d] = r.date.split('-');
  return `${Number(m)}/${Number(d)}`;
}

async function loadRecords() {
  const base = await fetch('data.json', { cache: 'no-cache' }).then(r => r.json());
  const local = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
  const all = [...(base.records || []), ...local];
  const measured = all.filter(r => !r.goal).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const goal = all.filter(r => r.goal);
  state.records = [...measured, ...goal];
}

/* 체형 이미지 변신 */
function goalIndex() {
  return state.records.findIndex(r => r.goal);
}

/* 첫 화면은 마지막 실측(최신 측정) 기록 */
function defaultIndex() {
  const gi = goalIndex();
  if (gi >= 0) return Math.max(0, gi - 1);
  return Math.max(0, state.records.length - 1);
}

/* 체형 이미지 레이어: 기록에 img가 있는 실측(11/26·12/27 …) → 목표 순서.
   img가 없는 기록은 가장 가까운(이전) 레이어 이미지를 그대로 보여 준다. */
function figureStops() {
  const stops = [];
  state.records.forEach((r, i) => {
    if (r.goal) stops.push({ i, src: 'assets/body-goal.webp' });
    else if (r.img) stops.push({ i, src: r.img });
  });
  return stops;
}

/* 레이어별 opacity(0~1): 0번(가장 오래된 이미지)은 항상 1,
   k번 레이어는 stops[k-1] → stops[k] 구간에서 0→1로 겹쳐진다 */
function figureOpacities(fIndex) {
  const stops = figureStops();
  if (stops.length < 2) return stops.map(() => 0);
  return stops.map((s, k) => {
    if (k === 0) return 1;
    const a = stops[k - 1];
    return clamp((fIndex - a.i) / (s.i - a.i), 0, 1);
  });
}

function applyFigure(fIndex) {
  const stops = figureStops();
  const ops = figureOpacities(fIndex);
  [...document.querySelectorAll('.figure-img')].forEach((el, k) => {
    if (k >= stops.length) { el.style.opacity = '0'; return; }
    if (el.getAttribute('src') !== stops[k].src) el.src = stops[k].src;
    el.style.opacity = ops[k].toFixed(3);
  });
  const t = ops.length ? ops[ops.length - 1] : 0;
  const stage = $('#stage');
  if (stage) stage.dataset.phase = t <= 0.001 ? 'before' : (t >= 0.999 ? 'goal' : 'morph');
  const hint = $('#figure-hint');
  if (hint) {
    hint.textContent = state.playing
      ? '변신 과정을 재생하는 중…'
      : (t >= 0.999
        ? '목표 체형 미리보기 · 슬라이더로 되돌아볼 수 있습니다'
        : '슬라이더를 움직이면 체형이 서서히 변합니다');
  }
}

function recordAt(fIndex) {
  const n = state.records.length;
  const i = clamp(fIndex, 0, n - 1);
  const i0 = Math.floor(i), i1 = Math.min(n - 1, i0 + 1);
  const t = i - i0;
  if (t < 0.001) return state.records[i0];
  // 화면 표시용: 가까운 기록
  return state.records[t < 0.5 ? i0 : i1];
}

/* =========================================================
   2. UI 렌더
   ========================================================= */
const $ = s => document.querySelector(s);

function fmt(v, digits = 1) {
  if (v == null) return '—';
  return Number(v).toFixed(digits);
}

function renderStats() {
  const r = recordAt(state.index);
  const first = state.records[0];
  const el = $('#stats');
  const cells = [
    { k: '체중', v: fmt(r.weight), u: 'kg', d: r.weight - first.weight, inv: true, est: r.estimated?.weight },
    { k: '골격근량', v: fmt(r.skeletalMuscle), u: 'kg', d: r.skeletalMuscle - first.skeletalMuscle, inv: false, est: r.estimated?.skeletalMuscle },
    { k: '체지방률', v: fmt(r.bodyFatPct), u: '%', d: r.bodyFatPct - first.bodyFatPct, inv: true, est: r.estimated?.bodyFatPct },
    { k: '체지방량', v: fmt(fatMassOf(r)), u: 'kg', d: fatMassOf(r) - fatMassOf(first), inv: true, est: r.estimated?.bodyFatMass },
    { k: 'BMI', v: fmt(bmiOf(r)), u: '', d: bmiOf(r) - bmiOf(first), inv: true, est: r.estimated?.bmi },
    { k: '복부지방률', v: fmt(waistOf(r), 2), u: '', d: waistOf(r) - waistOf(first), inv: true, est: r.estimated?.waistRatio },
    { k: '내장지방', v: fmt(visceralOf(r), 0), u: '레벨', d: visceralOf(r) - visceralOf(first), inv: true, est: r.estimated?.visceralFat },
    { k: '기초대사량', v: r.bmr ? fmt(r.bmr, 0) : '—', u: 'kcal', d: null },
  ];
  el.innerHTML = cells.map(c => {
    let d = '';
    if (c.d != null && Math.abs(c.d) > 0.001 && c.d !== 0) {
      const good = c.inv ? c.d < 0 : c.d > 0;
      d = `<div class="d ${good ? 'down' : 'up'}">${c.d > 0 ? '+' : ''}${c.d.toFixed(2).replace(/\.?0+$/, '')}</div>`;
    }
    return `<div class="stat"><div class="k">${c.k}</div>
      <div class="v">${c.v}${c.u ? `<small>${c.u}</small>` : ''}${c.est ? '<i class="est">추정</i>' : ''}</div>${d}</div>`;
  }).join('');

  $('#record-date').textContent = r.goal ? '목표 체형' : dateText(r);
  $('#record-label').textContent = r.goal
    ? 'Goal 시뮬레이션 미리보기'
    : `${labelOf(r)} · ${HEIGHT_CM}cm`;
  $('#score-value').textContent = scoreOf(r);

  $('#pill-date').textContent = r.goal ? 'GOAL' : dateText(r);
  $('#pill-shape').textContent = `체지방 ${fmt(r.bodyFatPct)}% · ${fmt(r.weight)}kg`;

  // timeline labels
  $('#timeline-labels').innerHTML = state.records.map((rec, i) => {
    const on = Math.round(state.index) === i ? 'on' : '';
    return `<span class="${on}">${shortDate(rec)}</span>`;
  }).join('');

  renderTips(r);
}

/* ---------- 맞춤 운동 순위 (19종 · 데이터에 따라 실시간 재정렬) ---------- */
/* 점수 = 지금 보고 있는 기록의 체지방·내장지방·복부·골격근 격차(0~1로 정규화) × 운동별 가중치
   + 유지 국면에서도 순서가 흔들리지 않게 하는 작은 기본값(0.18배) */
const MOVE_LIB = [
  /* 유산소 · 코어 */
  {
    id: 'walk', name: '빠르게 걷기', reps: '시속 6km · 30~45분', grp: 'abs', base: 0.26, tag: '체지방·심폐',
    fit: c => 1.00 * c.F + 0.10 * c.M + 0.05 * c.C,
    why: c => `체지방률 <b>${fmt(c.bf)}%</b> · BMI <b>${fmt(c.bmi)}</b> — 30분 넘게 중강도로 걸으면 지방이 주 연료가 됩니다.`,
  },
  {
    id: 'postmeal', name: '식후 산책', reps: '식후 10~15분', grp: 'abs', base: 0.18, tag: '내장지방·혈당',
    fit: c => 0.40 * c.F + 0.80 * c.C + 0.20 * c.visA,
    why: c => `내장지방 <b>${fmt(c.vis, 0)}레벨</b> · 복부지방률 <b>${fmt(c.waist, 2)}</b> — ${c.vis >= 9 ? '식후 걷기가 혈당 급등과 내장지방을 가장 먼저 눌러 줍니다.' : '식후 혈당을 완만하게 다스리는 보조 수단입니다.'}`,
  },
  {
    id: 'incline', name: '인클라인 트레드밀', reps: '경사 8~12% · 30분', grp: 'abs', base: 0.20, tag: '체지방·하체',
    fit: c => 0.85 * c.F + 0.25 * c.M,
    why: c => `체지방률 <b>${fmt(c.bf)}%</b> · 골격근/체중 <b>${fmt(c.m)}%</b> — 경사 걷기는 무릎 부담을 줄이면서 하체·심폐를 함께 씁니다.`,
  },
  {
    id: 'bike', name: '실내자전거', reps: '30~45분', grp: 'abs', base: 0.24, tag: '저충격 유산소',
    fit: c => 0.72 * c.F + 0.18 * c.M,
    why: (c, r) => `체중 <b>${fmt(r.weight)}kg</b> — 관절 충격이 적어 체중이 실린 지금 오래 타기 좋습니다.`,
  },
  {
    id: 'stairs', name: '계단·언덕 걷기', reps: '일상에 섞기', grp: 'lower', base: 0.16, tag: '하체·심폐',
    fit: c => 0.50 * c.F + 0.60 * c.M,
    why: (c, r) => `골격근량 <b>${fmt(r.skeletalMuscle)}kg</b>(목표 ${fmt(c.targetSM)}kg) — 계단은 하체 근력과 심폐를 동시에 씁니다.`,
  },
  {
    id: 'calf', name: '카프 레이즈', reps: '15회 × 3세트', grp: 'lower', base: 0.20, tag: '종아리·혈당·순환',
    fit: c => 0.45 * c.F + 0.30 * c.C + 0.20 * c.M + 0.20 * c.legDef,
    why: c => `체지방률 <b>${fmt(c.bf)}%</b> · 복부지방률 <b>${fmt(c.waist, 2)}</b> — 종아리(가자미근)를 쓰면 식후 혈당과 다리 순환이 함께 좋아집니다.`,
  },

  /* 하체 · 둔근 */
  {
    id: 'squat', name: '스쿼트', reps: '3세트 × 10~12회', grp: 'lower', base: 0.28, tag: '하체 근력 보강',
    fit: c => 0.95 * c.M + 0.25 * c.F + 0.30 * c.legDef,
    why: c => `골격근/체중 <b>${fmt(c.m)}%</b>(표준 42~45%) — 큰 허벅지 근육이 기초대사량을 끌어올립니다.`,
  },
  {
    id: 'legpress', name: '레그프레스', reps: '3세트 × 12회', grp: 'lower', base: 0.22, tag: '하체 근력·허리 안전',
    fit: c => 0.88 * c.M + 0.20 * c.F + 0.28 * c.legDef,
    why: (c, r) => `골격근 <b>${fmt(r.skeletalMuscle)}kg</b>${r.bmr ? ` · 기초대사량 <b>${fmt(r.bmr, 0)}kcal</b>` : ''} — 허리 부담 없이 하체에 무게를 싣습니다.`,
  },
  {
    id: 'lunge', name: '런지', reps: '2세트 × 10회 (양쪽)', grp: 'lower', base: 0.20, tag: '하체 균형·힙',
    fit: c => 0.78 * c.M + 0.22 * c.F + 0.30 * c.legDef,
    why: c => `골격근/체중 <b>${fmt(c.m)}%</b> — 한 발씩 쓰면 엉덩이 근육과 균형이 같이 살아납니다.`,
  },
  {
    id: 'bridge', name: '힙 브릿지', reps: '15회 × 3세트', grp: 'lower', base: 0.27, tag: '둔근·허리 보호',
    fit: c => 0.55 * c.M + 0.60 * c.C + 0.25 * c.legDef + 0.10 * c.F,
    why: c => `복부지방률 <b>${fmt(c.waist, 2)}</b> · 내장지방 <b>${fmt(c.vis, 0)}레벨</b> — 누워서 하는 동작이라 허리를 다치지 않고 엉덩이·코어를 함께 깨웁니다.`,
  },

  /* 상체 · 자세 */
  {
    id: 'pulldown', name: '랫풀다운', reps: '3세트 × 10회', grp: 'upper', base: 0.20, tag: '등·어깨 라인',
    fit: c => 0.72 * c.M + 0.12 * c.F + 0.30 * c.armDef,
    why: (c, r) => `인바디점수 <b>${scoreOf(r)}점</b> · 골격근/체중 <b>${fmt(c.m)}%</b> — 등 근육이 받쳐 줘야 허리 부담이 줄고 상체 라인이 섭니다.`,
  },
  {
    id: 'row', name: '시티드 로우', reps: '3세트 × 12회', grp: 'upper', base: 0.22, tag: '자세·등 근육',
    fit: c => 0.74 * c.M + 0.10 * c.F + 0.30 * c.armDef,
    why: c => `골격근/체중 <b>${fmt(c.m)}%</b> — 날개뼈를 모으는 힘이 자세를 세우고 굽은 어깨를 폅니다.`,
  },
  {
    id: 'pullapart', name: '밴드 풀 어파트', reps: '15회 × 3세트', grp: 'upper', base: 0.17, tag: '굽은 어깨·자세 교정',
    fit: c => 0.42 * c.M + 0.30 * c.C + 0.30 * c.armDef,
    why: c => `골격근/체중 <b>${fmt(c.m)}%</b> — 밴드 하나로 어깨 뒤쪽을 깨워 굽은 등을 펴는 보조 운동입니다.`,
  },
  {
    id: 'pushup', name: '푸시업', reps: '주 2회', grp: 'upper', base: 0.12, tag: '가슴·코어',
    fit: c => 0.52 * c.M + 0.08 * c.F + 0.26 * c.armDef,
    why: () => '가슴·삼두를 집에서 무게 없이 보강합니다.',
  },
  {
    id: 'shoulderpress', name: '숄더프레스', reps: '주 2회', grp: 'upper', base: 0.14, tag: '어깨 근력',
    fit: c => 0.58 * c.M + 0.06 * c.F + 0.26 * c.armDef,
    why: () => '어깨 근력을 보조로 채워 굽은 어깨·거북목을 막습니다.',
  },
  {
    id: 'carry', name: '파머스 워크', reps: '20m × 4회', grp: 'upper', base: 0.23, tag: '악력·코어·전신',
    fit: c => 0.55 * c.M + 0.35 * c.C + 0.20 * c.F,
    why: c => `골격근/체중 <b>${fmt(c.m)}%</b> · 복부지방률 <b>${fmt(c.waist, 2)}</b> — 무거운 것을 들고 걸으면 악력·코어·심폐를 한 번에 잡습니다.`,
  },

  /* 코어 */
  {
    id: 'plank', name: '플랭크', reps: '30~45초 × 3', grp: 'abs', base: 0.18, tag: '코어·자세',
    fit: c => 0.85 * c.C + 0.25 * c.M + 0.25 * c.trunkDef,
    why: c => `복부지방률 <b>${fmt(c.waist, 2)}</b> · 내장지방 <b>${fmt(c.vis, 0)}레벨</b> — 코어가 받쳐야 유산소·근력 자세가 버팁니다.`,
  },
  {
    id: 'deadbug', name: '데드버그', reps: '10회 × 3', grp: 'abs', base: 0.14, tag: '허리 안전 코어',
    fit: c => 0.80 * c.C + 0.20 * c.M + 0.25 * c.trunkDef,
    why: c => `복부지방률 <b>${fmt(c.waist, 2)}</b> — 허리를 바닥에 붙여 코어를 안전하게 강화합니다.`,
  },

  /* 전신 */
  {
    id: 'fullbody', name: '전신 근력', reps: '주 3회 · 각 40분', grp: 'full', base: 0.30, tag: '전신·기초대사',
    fit: c => 0.55 * c.M + 0.25 * c.F + 0.20 * c.C,
    why: () => '전신 근육을 한 번에 — 근육 유지와 기초대사량에 가장 효율적입니다.',
  },
];

const AREA_NOTES = {
  abs: [
    '주 3~4회 중강도 유산소로 주 150~250분 누적이 목표',
    '강도는 “숨이 차지만 대화는 가능한” 수준(RPE 5~6)',
    '복부만 골라 빠지지는 않으므로 식사량 조절(야식·음주)을 함께',
  ],
  lower: [
    '주 2회 하체 근력, 세트 사이 60~90초 휴식',
    '“마지막 2회가 힘든” 무게로 자세 우선',
    '근육 손실 방지용 단백질 — 체중 1kg당 1.2~1.6g (하루 약 105~140g)',
  ],
  upper: [
    '어깨를 뒤로 모으는 자세를 의식하면 등 근육이 제대로 쓰입니다',
    '상체는 주 2회, 하체 운동한 날 다음날로 두면 회복이 좋습니다',
  ],
  full: [
    '근력 운동과 유산소를 같은 날 할 때는 근력을 먼저, 유산소를 뒤에',
    '단백질은 체중 1kg당 1.2~1.6g 유지, 수분 하루 2L',
    '월 1회 인바디 재측정으로 체지방률 ±1% 안에서 관리',
  ],
};

/* ---------- 동작 가이드 모달 (큰 그림 + 쉬운 설명) ---------- */
const MOVE_GUIDE = {
  walk: '팔을 크게 흔들며 숨이 조금 찰 정도로 걸어요. 대화는 되지만 노래는 힘든 속도(시속 5~6km)가 알맞습니다.',
  postmeal: '식사 후 10~15분 천천히 걸어요. 혈당이 급하게 오르는 것을 막아 주고 소화도 편해집니다.',
  incline: '트레드밀 경사를 8~12%로 올리고 손잡이는 잡지 않아요. 무릎 부담은 적고 엉덩이·허벅지가 더 쓰입니다.',
  bike: '안장은 서 있을 때 골반 높이에 맞춰요. 무릎이 완전히 펴지지 않을 만큼만 발을 돌립니다.',
  stairs: '발 전체를 계단에 올리고 허리를 세워 올라가요. 내려올 때는 엘리베이터를 쓰면 무릎이 편합니다.',
  squat: '의자에 앉듯 엉덩이를 뒤로 빼며 무릎을 굽혀요. 무릎이 발끝보다 앞으로 나가지 않게, 시선은 정면을 봅니다.',
  legpress: '발바닥 전체로 발판을 밀고, 무릎을 끝까지 펴서 걸지 않아요. 되돌아올 때는 천천히 3초 동안.',
  lunge: '한 발을 앞으로 내딛고 뒷무릎을 바닥 쪽으로 내려요. 앞무릎이 발끝보다 앞으로 나가지 않게 합니다.',
  pulldown: '바를 잡고 어깨를 귀에서 멀어지게 내린 뒤, 팔꿈치를 옆구리 쪽으로 당겨요. 허리를 젖히지 말고 가슴을 폅니다.',
  row: '손잡이를 배꼽 쪽으로 당기며 날개뼈를 등 가운데로 모아요. 어깨가 귀 쪽으로 올라가지 않게 합니다.',
  pushup: '손을 어깨보다 조금 넓게 짚고 몸을 일직선으로 유지해요. 가슴이 바닥에 가까워질 때까지 내려가고, 힘들면 무릎을 대고 해도 됩니다.',
  shoulderpress: '덤벨을 귀 옆에서 시작해 머리 위로 밀어 올려요. 허리가 꺾이지 않게 배에 힘을 주고 팔은 끝까지 펴지 않습니다.',
  plank: '팔꿈치와 발끝으로 몸을 일직선으로 받쳐요. 엉덩이가 올라가거나 처지지 않게, 숨은 계속 쉬어 주세요.',
  deadbug: '누워서 허리를 바닥에 붙이고 반대쪽 팔과 다리를 천천히 뻗어요. 허리가 뜨면 동작을 작게 줄이세요.',
  fullbody: '바벨을 어깨에 얹고 앉았다 일어나요. 자세가 흐트러지지 않는 무게만 쓰고 가슴을 편 채로 합니다.',
  bridge: '누워서 무릎을 세우고, 발뒤꿈치로 바닥을 밀며 엉덩이를 들어 올려요. 허리를 꺾지 말고 엉덩이에 힘을 주고 1초 멈춥니다.',
  calf: '발 앞부분을 계단 끝에 걸치고 뒤꿈치를 천천히 올렸다 내려요. 내려올 때 2초 동안 버티면 종아리와 순환에 더 좋습니다.',
  pullapart: '밴드를 어깨너비로 잡고 가슴 앞에서 양옆으로 당겨요. 어깨가 올라가지 않게, 날개뼈를 모으는 느낌으로 합니다.',
  carry: '무거운 물건을 양손에 들고 허리를 세운 채 짧게 걸어요. 팔이 늘어지지 않게 어깨를 뒤로 두고 배에 힘을 줍니다.',
};

function musclePct(r) {
  return (r.skeletalMuscle / r.weight) * 100;
}

/* 부위별 근육(표준=100%)을 넣어 두면 그 부위 운동이 더 올라간다. 없으면 0(중립). */
function ctxOf(r) {
  const goal = state.records.find(x => x.goal);
  const targetSM = goal && goal.skeletalMuscle ? goal.skeletalMuscle : 36;
  const parts = r.muscleParts || {};
  const def = v => (v == null ? 0 : clamp((100 - v) / 30, 0, 1));

  const bf = r.bodyFatPct;
  const vis = visceralOf(r);
  const waist = waistOf(r);
  const bmi = bmiOf(r);
  const m = musclePct(r);

  const fatA = clamp((bf - 18) / 12, 0, 1);      // 체지방률 18% 초과분
  const visA = clamp((vis - 7) / 6, 0, 1);        // 내장지방 7레벨 초과분
  const waistA = clamp((waist - 0.86) / 0.16, 0, 1); // 복부지방률 0.86 초과분
  const bmiA = clamp((bmi - 24) / 5, 0, 1);       // BMI 24 초과분

  const F = 0.40 * fatA + 0.28 * visA + 0.18 * waistA + 0.14 * bmiA;
  const M = 0.70 * clamp((44 - m) / 9, 0, 1) + 0.30 * clamp((targetSM - r.skeletalMuscle) / 3, 0, 1);
  const C = 0.50 * visA + 0.50 * waistA;

  return {
    bf, vis, waist, bmi, m, F, M, C, visA, waistA, fatA, bmiA, targetSM,
    legDef: def(parts.leg), armDef: def(parts.arm), trunkDef: def(parts.trunk),
  };
}

function rankMoves(r) {
  const c = ctxOf(r);
  return MOVE_LIB
    .map(mv => ({ ...mv, c, r, fit: mv.fit(c) }))
    .map(x => ({ ...x, s: x.fit + x.base * 0.18 }))
    .sort((a, b) => b.s - a.s);
}

function rankOf(rec) {
  const map = new Map();
  rankMoves(rec).forEach((x, i) => map.set(x.id, i));
  return map;
}

/* 바로 앞 측정 기록(순위 변동 표시용) */
function prevRecordOf(r) {
  if (r.goal) return null;
  const i = state.records.findIndex(x => x === r);
  if (i <= 0) return null;
  const p = state.records[i - 1];
  return p && !p.goal ? p : null;
}

let tipsKey = null;
let weekData = null;   // 요일 탭이 다시 그릴 때 쓰는 최신 순위·기록

function rankItem(mv, i, prevRank) {
  const n = i + 1;
  const tier = n === 1 ? 'p1' : n === 2 ? 'p2' : n === 3 ? 'p3' : 'pN';
  let delta = '';
  if (prevRank && prevRank.has(mv.id)) {
    const d = prevRank.get(mv.id) - i;   // 양수 = 순위 상승
    if (d !== 0) delta = `<span class="rank-delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'}${Math.abs(d)}</span>`;
  }
  return `
    <div class="move rank-item ${tier}" role="button" tabindex="0" data-move="${mv.id}" data-name="${mv.name}" data-reps="${mv.reps}" aria-label="${n}순위 ${mv.name} — 동작 크게 보기">
      <div class="rank-no"><b>${n}</b><span>순위</span></div>
      <div class="move-art rank-art">${moveArt(mv.id, true)}</div>
      <div class="rank-body">
        <div class="rank-head"><span class="move-name">${mv.name}</span>${delta}</div>
        <div class="rank-line">
          <span class="rank-badge">${n}순위${n === 1 ? ' · 맞춤 추천' : ''}</span>
          <span class="rank-tag">${mv.tag}</span>
        </div>
        <div class="move-reps">${mv.reps}</div>
        <p class="rank-why">${mv.why(mv.c, mv.r)}</p>
      </div>
      <span class="move-zoom" aria-hidden="true">
        <svg viewBox="0 0 16 16" fill="none" stroke="rgba(46,230,168,0.95)" stroke-width="1.7" stroke-linecap="round"><circle cx="6.6" cy="6.6" r="4.3"/><path d="M9.9 9.9l3.5 3.5"/></svg>
      </span>
    </div>`;
}

/* 순위 카드 영상 지연 재생(v78): 카드에 보일 때만 mp4를 내려받아 재생하고,
   화면 밖으로 나가면 잠시 멈춘다. 모달 영상은 moveArt(id) 그대로 즉시 재생 */
let lazyVideoObserver = null;
function observeLazyVideos(root) {
  if (!root) return;
  if (lazyVideoObserver) lazyVideoObserver.disconnect();
  lazyVideoObserver = null;
  const vids = [...root.querySelectorAll('video.mv-lazy')];
  if (!vids.length) return;
  const play = v => {
    if (!v.getAttribute('src')) v.src = v.dataset.src;
    const p = v.play();
    if (p && p.catch) p.catch(() => {});
  };
  if (!('IntersectionObserver' in window)) { vids.forEach(play); return; }
  lazyVideoObserver = new IntersectionObserver(entries => {
    entries.forEach(en => {
      const v = en.target;
      if (en.isIntersecting) play(v);
      else if (!v.paused) v.pause();
    });
  }, { rootMargin: '80px 0px', threshold: 0.01 });
  vids.forEach(v => lazyVideoObserver.observe(v));
}

function renderTips(r) {
  if (r === tipsKey) return;
  tipsKey = r;

  const ranked = rankMoves(r);
  const c = ranked[0].c;
  const maintain = !!r.goal || ranked[0].fit < 0.30;
  const prev = prevRecordOf(r);
  const prevRank = prev ? rankOf(prev) : null;

  $('#tips-for').textContent = r.goal ? '목표 체형 기준 · 19종' : `${dateText(r)} 기준 · 19종`;

  let lead;
  if (r.goal) {
    lead = `목표 수치(<b>체지방 ${fmt(r.bodyFatPct)}% · 골격근 ${fmt(r.skeletalMuscle)}kg</b>)에 닿은 상태 — 이제는 줄이는 국면이 아니라 <b>지키고 다듬는</b> 순서입니다.`;
  } else if (maintain) {
    lead = `지금은 <b>유지·강화</b> 국면 — 전신 근력과 하체를 앞세웠습니다. 기록을 추가하면 순위가 바로 다시 계산됩니다.`;
  } else if (c.F >= c.M) {
    lead = `<b>체지방 감량 국면</b> — 체지방 <b>${fmt(c.bf)}%</b> · 내장지방 <b>${fmt(c.vis, 0)}레벨</b> · 복부지방률 <b>${fmt(c.waist, 2)}</b>이라 유산소·코어를 앞세웠습니다.`;
  } else {
    lead = `<b>근육 보강 국면</b> — 골격근/체중 <b>${fmt(c.m)}%</b>(표준 42~45%)이라 하체·등 근력을 앞세웠습니다.`;
  }
  $('#tips-lead').innerHTML = lead;

  $('#tips-list').innerHTML = ranked.map((mv, i) => rankItem(mv, i, prevRank)).join('');
  observeLazyVideos($('#tips-list'));

  const topGrp = maintain ? 'full' : ranked[0].grp;
  $('#tips-notes').innerHTML = `<ul class="tip-notes">${(AREA_NOTES[topGrp] || [])
    .map(n => `<li>${n}</li>`).join('')}</ul>`;

  weekData = { ranked, maintain, r };
  renderWeek();
}

/* ---------- 요일별 추천 운동 (월~일 탭 메뉴 · 오늘 기본 선택) ---------- */
const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const WEEK_SEQ = [1, 2, 3, 4, 5, 6, 0];          // 탭 순서: 월 → 일
const KIND_SHORT = { strength: '근력', cardio: '유산소', walk: '걷기', rest: '휴식' };
const KIND_BADGE = { strength: '근력', cardio: '유산소', walk: '걷기', rest: '회복' };

function buildWeek(ranked, maintain) {
  const areas = [...new Set(ranked.slice(0, 4).map(x => x.grp))];
  const has = id => areas.includes(id);
  let plan;
  if (maintain) {
    plan = [
      { t: '전신 근력 A', k: 'strength' },
      { t: '유산소 25분', k: 'cardio' },
      { t: '전신 근력 B', k: 'strength' },
      { t: '가벼운 걷기', k: 'walk' },
      { t: '유산소 인터벌', k: 'cardio' },
      { t: '근력·코어', k: 'strength' },
      { t: '휴식', k: 'rest' },
    ];
  } else {
    plan = [
      has('lower') || has('full') ? { t: '하체 근력', k: 'strength' } : { t: '전신 근력', k: 'strength' },
      has('abs') ? { t: '유산소 40분', k: 'cardio' } : { t: '걷기 40분', k: 'walk' },
      has('upper') ? { t: '상체·코어', k: 'strength' } : { t: '코어 서킷', k: 'strength' },
      has('abs') ? { t: '유산소 30분', k: 'cardio' } : { t: '가벼운 걷기', k: 'walk' },
      has('lower') || has('full') ? { t: '하체·코어', k: 'strength' } : { t: '전신 근력', k: 'strength' },
      { t: '걷기 60분', k: 'walk' },
      { t: '휴식', k: 'rest' },
    ];
  }
  return plan.map((p, i) => ({ i: WEEK_SEQ[i], d: DAY_NAMES[WEEK_SEQ[i]], ...p }));
}

/* 그 날 종류에 맞는 '지금 수치 기준' 상위 운동 3종 (순위 카드의 전체 순위 번호와 함께) */
const MOVE_FAM = {
  cardio: ['walk', 'postmeal', 'incline', 'bike', 'stairs'],
  core: ['plank', 'deadbug', 'bridge'],
  lower: ['squat', 'legpress', 'lunge', 'bridge', 'calf', 'stairs'],
  upper: ['pulldown', 'row', 'pullapart', 'pushup', 'shoulderpress', 'carry'],
  full: ['fullbody'],
  light: ['postmeal', 'walk', 'calf'],
};

function dayIds(plan) {
  const t = plan.t;
  if (plan.k === 'rest') return MOVE_FAM.light;
  if (plan.k === 'cardio' || plan.k === 'walk') return MOVE_FAM.cardio;
  if (t.includes('상체')) return [...MOVE_FAM.upper, ...MOVE_FAM.core];
  if (t.includes('하체')) return t.includes('코어') ? [...MOVE_FAM.lower, ...MOVE_FAM.core] : MOVE_FAM.lower;
  if (t.includes('코어')) {
    return t.includes('근력')
      ? [...MOVE_FAM.full, ...MOVE_FAM.core, ...MOVE_FAM.lower, ...MOVE_FAM.upper]
      : MOVE_FAM.core;
  }
  return [...MOVE_FAM.full, ...MOVE_FAM.lower, ...MOVE_FAM.upper, ...MOVE_FAM.core];
}

function dayMoves(ranked, plan) {
  const rankNo = new Map(ranked.map((m, i) => [m.id, i + 1]));
  const ids = new Set(dayIds(plan));
  // 순위표 순서 그대로 → 그 날 종류 안에서 지금 수치 기준 상위 3종
  const pick = ranked.filter(m => ids.has(m.id)).slice(0, 3);
  if (pick.length < 3) {
    pick.push(...ranked.filter(m => !pick.includes(m)).slice(0, 3 - pick.length));
  }
  return pick.map(mv => ({ mv, n: rankNo.get(mv.id) }));
}

function renderWeek() {
  if (!weekData) return;
  const { ranked, maintain, r } = weekData;
  const days = buildWeek(ranked, maintain);
  const today = new Date().getDay();
  const sel = days.find(x => x.i === state.day) || days.find(x => x.i === today) || days[0];

  const cap = $('#week-caption');
  if (cap) cap.textContent = `오늘 ${DAY_NAMES[today]}요일`;

  const tabs = $('#day-tabs');
  if (tabs) {
    tabs.innerHTML = days.map(x => {
      const on = x.i === sel.i;
      const isToday = x.i === today;
      return `<button type="button" class="day-tab${isToday ? ' is-today' : ''}${on ? ' on' : ''}" role="tab"
        aria-selected="${on}" data-day="${x.i}" aria-label="${x.d}요일 ${x.t}${isToday ? ' (오늘)' : ''}">
        ${x.d}<small>${isToday ? '오늘' : (KIND_SHORT[x.k] || '')}</small></button>`;
    }).join('');
    if (!tabs.dataset.ready) {
      tabs.addEventListener('click', e => {
        const b = e.target.closest('[data-day]');
        if (!b) return;
        state.day = Number(b.dataset.day);
        renderWeek();
      });
      tabs.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const b = e.target.closest('[data-day]');
        if (!b) return;
        e.preventDefault();
        const order = WEEK_SEQ;
        const at = order.indexOf(Number(b.dataset.day));
        const next = order[(at + (e.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
        state.day = next;
        renderWeek();
        const nb = tabs.querySelector(`[data-day="${next}"]`);
        if (nb) nb.focus();
      });
      tabs.dataset.ready = '1';
    }
  }

  const panel = $('#day-panel');
  if (!panel) return;
  const moves = dayMoves(ranked, sel);
  const badge = KIND_BADGE[sel.k] || '운동';
  const note = sel.k === 'rest'
    ? '회복일 — 상위 순위에서 가벼운 동작만 골랐습니다.'
    : `${r.goal ? '목표 체형' : dateText(r)} 수치 기준 상위 ${moves.length}종 — 아래 순위 카드와 같은 순서입니다.`;
  panel.className = `day-panel ${sel.k}`;
  panel.innerHTML = `
    <div class="dp-head">
      <b>${sel.d}요일 · ${sel.t}${sel.i === today ? ' <em>오늘</em>' : ''}</b>
      <span class="dp-badge">${badge}</span>
    </div>
    <div class="dp-list">${moves.map(({ mv, n }) => `
      <div class="dp-move${n <= 3 ? ' n' + n : ''}" role="button" tabindex="0" data-move="${mv.id}" data-name="${mv.name}" data-reps="${mv.reps}"
        aria-label="${n}순위 ${mv.name} — 동작 크게 보기">
        <span class="dp-rank"><b>${n}</b>순위</span>
        <div class="dp-body">
          <div class="dp-name">${mv.name}</div>
          <div class="dp-reps">${mv.reps}</div>
        </div>
        <span class="dp-tag">${mv.tag}</span>
      </div>`).join('')}
    </div>
    <p class="dp-note">${note}</p>`;
}

function renderTable() {
  const rs = state.records;
  const rows = [
    ['체중', r => fmt(r.weight) + 'kg', true],
    ['골격근량', r => fmt(r.skeletalMuscle) + 'kg', false],
    ['체지방량', r => fmt(fatMassOf(r)) + 'kg', true],
    ['체지방률', r => fmt(r.bodyFatPct) + '%', true],
    ['BMI', r => fmt(bmiOf(r)), true],
    ['인바디점수', r => String(scoreOf(r)), false],
    ['복부지방률', r => fmt(waistOf(r), 2), true],
    ['내장지방', r => fmt(visceralOf(r), 0) + '레벨', true],
  ];
  const head = `<thead><tr><th>항목</th>${rs.map(r => `<th>${shortDate(r)}</th>`).join('')}<th>변화</th></tr></thead>`;
  const body = rows.map(([name, fn, lowerBetter]) => {
    const first = rs[0], last = rs[rs.length - 1];
    const cells = rs.map(r => `<td class="${r.goal ? 'goal' : ''}">${fn(r)}</td>`).join('');
    const fv = parseFloat(fn(first)), lv = parseFloat(fn(last));
    const diff = lv - fv;
    const good = lowerBetter ? diff < 0 : diff > 0;
    const diffTxt = isNaN(diff) || Math.abs(diff) < 0.001 ? '—'
      : `<span class="${good ? 'delta-good' : 'delta-bad'}">${diff > 0 ? '+' : ''}${diff.toFixed(1)}</span>`;
    return `<tr><td>${name}</td>${cells}<td>${diffTxt}</td></tr>`;
  }).join('');
  $('#cmp-table').innerHTML = head + `<tbody>${body}</tbody>`;
}

/* ---------- 수치 변화 그래프 ---------- */
const METRICS = [
  { id: 'weight', name: '체중', unit: 'kg', digits: 1, lower: true, get: r => r.weight },
  { id: 'skeletalMuscle', name: '골격근량', unit: 'kg', digits: 1, lower: false, get: r => r.skeletalMuscle },
  { id: 'bodyFatPct', name: '체지방률', unit: '%', digits: 1, lower: true, get: r => r.bodyFatPct },
  { id: 'bodyFatMass', name: '체지방량', unit: 'kg', digits: 1, lower: true, get: fatMassOf },
  { id: 'bmi', name: 'BMI', unit: '', digits: 1, lower: true, get: bmiOf },
  { id: 'waistRatio', name: '복부지방률', unit: '', digits: 2, lower: true, get: waistOf },
  { id: 'visceralFat', name: '내장지방', unit: '레벨', digits: 0, lower: true, get: visceralOf },
  { id: 'score', name: '인바디점수', unit: '점', digits: 0, lower: false, get: scoreOf },
];

let chartMetric = 'weight';
let chartSig = '';
let chartObserver = null;

function renderChartTabs() {
  const el = document.getElementById('chart-tabs');
  if (!el || el.dataset.ready) return;
  el.innerHTML = METRICS.map(m =>
    `<button class="chart-tab${m.id === chartMetric ? ' on' : ''}" data-metric="${m.id}" role="tab">${m.name}</button>`).join('');
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-metric]');
    if (!b) return;
    chartMetric = b.dataset.metric;
    [...el.children].forEach(c => c.classList.toggle('on', c === b));
    chartSig = '';
    renderChart();
  });
  el.dataset.ready = '1';
}

function observeChart() {
  const host = document.getElementById('chart-plot');
  if (!host || chartObserver) return;
  chartObserver = new ResizeObserver(() => {
    clearTimeout(host._t);
    host._t = setTimeout(() => renderChart(), 120);
  });
  chartObserver.observe(host);
}

function niceStep(rough, integer) {
  if (!isFinite(rough) || rough <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const nrm = rough / mag;
  let step = (nrm <= 1 ? 1 : nrm <= 2 ? 2 : nrm <= 2.5 ? 2.5 : nrm <= 5 ? 5 : 10) * mag;
  if (integer) step = Math.max(1, Math.round(step));
  return step;
}

function renderChart() {
  const host = document.getElementById('chart-plot');
  const sum = document.getElementById('chart-sum');
  if (!host) return;

  const m = METRICS.find(x => x.id === chartMetric) || METRICS[0];
  const meas = state.records.filter(r => !r.goal && m.get(r) != null);
  const goal = state.records.find(r => r.goal);
  const goalV = goal && m.get(goal) != null ? m.get(goal) : null;

  const W = Math.max(240, Math.round(host.clientWidth || 320));
  const sig = [m.id, W, m.digits, meas.map(r => `${r.date}:${m.get(r)}`).join(','), goalV].join('|');
  if (sig === chartSig) return;
  chartSig = sig;

  if (!meas.length) {
    host.innerHTML = '<p class="chart-empty">표시할 측정 기록이 없습니다.</p>';
    if (sum) sum.innerHTML = '';
    return;
  }

  const digits = v => (m.digits ? Number(v).toFixed(m.digits) : String(Math.round(v)));
  const H = W < 420 ? 190 : 214;
  const padL = m.digits === 0 ? 26 : 34;
  const padR = 10, padT = 26, padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const vals = meas.map(m.get);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1e-9) {
    const p = Math.max(0.5, Math.abs(hi) * 0.02);
    lo -= p; hi += p;
  }
  /* 보기 좋은 눈금(1·2·2.5·5·10 배수)으로 축 범위를 맞춘다 */
  const step = niceStep((hi - lo) / 3, m.digits === 0);
  const lo0 = Math.floor(lo / step) * step;
  const hi0 = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = lo0; v <= hi0 + step * 1e-6; v += step) ticks.push(v);
  lo = lo0; hi = hi0;
  const yOf = v => padT + (1 - (v - lo) / (hi - lo)) * plotH;
  const n = meas.length;
  const xOf = i => (n === 1 ? padL + plotW / 2 : padL + (plotW * i) / (n - 1));

  /* 눈금 + 축 라벨 */
  const grid = ticks.map(t => {
    const yy = yOf(t).toFixed(1);
    return `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="rgba(255,255,255,0.07)" stroke-width="1"/>` +
      `<text x="${padL - 7}" y="${(Number(yy) + 3.2).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#7f8c9d">${digits(t)}</text>`;
  }).join('');

  /* 목표선 (그래프 범위 안에 있을 때만) */
  let goalEl = '';
  if (goalV != null && goalV >= lo && goalV <= hi) {
    const gy = yOf(goalV).toFixed(1);
    goalEl = `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="#6aa9ff" stroke-width="1.4" stroke-dasharray="4 4" opacity=".7"/>` +
      `<text x="${W - padR}" y="${(Number(gy) - 5).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#9dc0ff">목표 ${digits(goalV)}${m.unit}</text>`;
  }

  /* 선 + 영역 */
  const pts = meas.map((r, i) => [xOf(i), yOf(m.get(r))]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const baseY = (padT + plotH).toFixed(1);
  const area = n > 1
    ? `<path d="${line}L${pts[n - 1][0].toFixed(1)} ${baseY}L${pts[0][0].toFixed(1)} ${baseY}Z" fill="url(#chartArea)"/>`
    : '';
  const stroke = n > 1
    ? `<path d="${line}" fill="none" stroke="#2ee6a8" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`
    : '';

  /* 점 + 수치 라벨 + 날짜 라벨 */
  const dots = meas.map((r, i) => {
    const [x, y] = pts[i];
    const last = i === n - 1;
    const anchor = n === 1 ? 'middle' : (i === 0 ? 'start' : (last ? 'end' : 'middle'));
    const dot = `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${last ? 4.4 : 3.4}" fill="#0d1219" stroke="#2ee6a8" stroke-width="2.2"/>` +
      (last ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8.5" fill="#2ee6a8" opacity=".14"/>` : '');
    const vx = Math.min(W - 12, Math.max(12, x));
    /* 첫 점이 최상단 눈금 부근이면 점 위 라벨이 y축 눈금과 겹친다 → 점 아래로 내려 그린다 (v78) */
    const dropBelow = i === 0 && n > 1 && (y - padT) < 26;
    const labelY = dropBelow ? y + 14.5 : y - 9;
    const label = `<text x="${vx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${last ? '#2ee6a8' : '#e9eef5'}">${digits(m.get(r))}</text>`;
    const dx = anchor === 'start' ? Math.max(padL, x) : (anchor === 'end' ? Math.min(W - padR, x) : x);
    const dt = `<text x="${dx.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" font-size="9.5" fill="#8c9aad">${shortDate(r)}</text>`;
    return dot + label + dt;
  }).join('');

  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${m.name} 변화 그래프">
    <defs><linearGradient id="chartArea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2ee6a8" stop-opacity="0.26"/>
      <stop offset="1" stop-color="#2ee6a8" stop-opacity="0"/>
    </linearGradient></defs>
    ${grid}${goalEl}${area}${stroke}${dots}
    <text x="6" y="12" text-anchor="start" font-size="9.5" fill="#7f8c9d">${m.unit || m.name}</text>
  </svg>`;

  /* 요약 */
  if (sum) {
    const a = m.get(meas[0]), b = m.get(meas[n - 1]);
    const d = b - a;
    const good = m.lower ? d < 0 : d > 0;
    let html = `<span>${shortDate(meas[0])} → ${shortDate(meas[n - 1])}</span>` +
      `<b>${digits(a)}${m.unit} → ${digits(b)}${m.unit}</b>`;
    if (n > 1 && Math.abs(d) > 1e-9) {
      html += `<span class="delta ${good ? 'good' : 'bad'}">${d > 0 ? '+' : ''}${digits(d)}${m.unit}</span>`;
    }
    if (goalV != null) html += `<span class="goal">목표 ${digits(goalV)}${m.unit}</span>`;
    sum.innerHTML = html;
  }
}

/* 날짜별 카드 이미지: 그 기록에 img가 있으면 자기 이미지, 없으면 이미지가 있는 첫 기록의 이미지로 표현 */
function galleryImgOf(r) {
  if (r.goal) return { src: 'assets/body-goal.webp', caption: '목표 체형 이미지' };
  if (r.img) return { src: r.img, caption: '실제 측정 기반 체형 이미지' };
  const ref = state.records.find(x => !x.goal && x.img);
  if (!ref) return { src: 'assets/body-current.webp', caption: '' };
  return { src: ref.img, caption: `${shortDate(ref)} 체형 이미지로 표현` };
}

function renderGallery() {
  const rs = state.records;
  $('#card-count').textContent = `${rs.length}개`;
  $('#gallery').innerHTML = rs.map((r, i) => {
    const isGoal = !!r.goal;
    const gi = galleryImgOf(r);
    const src = gi.src;
    let caption = gi.caption;
    if (r.local) caption = '이미지 없음 · 수치만 기록';
    return `<div class="g-card">
      <div class="g-thumb">${r.local
        ? '<div class="ph">사진<br/>없음</div>'
        : `<img src="${src}" alt="${dateText(r)} 체형" loading="lazy" />`}</div>
      <div class="g-body">
        <div class="g-date">${isGoal ? '🎯 목표 체형' : dateText(r)}</div>
        <div class="g-sub">${labelOf(r)}${caption ? ' · ' + caption : ''}</div>
        <div class="g-metrics">
          <span class="${isGoal ? 'hl' : ''}">${fmt(r.weight)}kg</span>
          <span>근육 ${fmt(r.skeletalMuscle)}kg</span>
          <span>체지방 ${fmt(r.bodyFatPct)}%</span>
          <span>점수 ${scoreOf(r)}</span>
        </div>
      </div>
    </div>`;
  }).join('');
}

function renderRecordList() {
  $('#record-list').innerHTML = state.records.map((r, i) => `
    <li>
      <div>
        <span class="r-date">${dateText(r)}</span>
        ${r.local ? '<span class="badge-local">이 기기</span>' : ''}
        <div class="r-meta">${fmt(r.weight)}kg · 골격근 ${fmt(r.skeletalMuscle)}kg · 체지방 ${fmt(r.bodyFatPct)}%</div>
      </div>
      ${r.local ? `<button class="del" data-del="${r.id}" aria-label="삭제">🗑</button>` : '<span class="r-meta">기본</span>'}
    </li>`).join('');
}

function refreshUI() {
  renderStats();
  renderTable();
  renderChart();
  renderGallery();
  renderRecordList();
  $('#date-slider').max = String(Math.max(1, state.records.length - 1));
  $('#compare-range').textContent =
    `${fmt(state.records[0].weight)}kg · ${fmt(state.records[0].bodyFatPct)}% → ` +
    `${fmt(state.records[state.records.length - 1].weight)}kg · ${fmt(state.records[state.records.length - 1].bodyFatPct)}%`;
  /* 비교 카드 태그(비포/애프터)는 하드코딩 대신 목표 직전 마지막 실측 · 목표값으로 갱신 (v78) */
  const measured = state.records.filter(r => !r.goal);
  const goal = state.records.find(r => r.goal);
  const before = measured[measured.length - 1];
  const after = goal || state.records[state.records.length - 1];
  if ($('#tag-before') && before) $('#tag-before').innerHTML = `비포 ${fmt(before.weight)}kg <em>→</em>`;
  if ($('#tag-after') && after) $('#tag-after').innerHTML = `<em>←</em> 애프터 ${fmt(after.weight)}kg`;
}
/* ---- compare slider (드래그 방향 = 드러나는 체형) ---- */
function initCompare() {
  const wrap = $('#compare');
  const clip = $('#compare-clip');
  const handle = $('#compare-handle');
  const hint = $('#compare-hint');
  const tagBefore = $('#tag-before');
  const tagAfter = $('#tag-after');
  let dragging = false;

  const setPos = x => {
    const r = wrap.getBoundingClientRect();
    const pct = clamp(((x - r.left) / r.width) * 100, 2, 98);
    clip.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
    handle.style.left = pct + '%';
    wrap.dataset.side = pct > 50 ? 'before' : 'after';
  };
  const down = e => {
    dragging = true;
    setPos(e.touches ? e.touches[0].clientX : e.clientX);
  };
  const up = () => { dragging = false; };

  handle.addEventListener('pointerdown', e => {
    dragging = true;
    handle.setPointerCapture?.(e.pointerId);
  });
  wrap.addEventListener('pointerdown', e => { dragging = true; setPos(e.clientX); });
  window.addEventListener('pointermove', e => { if (dragging) setPos(e.clientX); });
  window.addEventListener('pointerup', up);

  clip.style.clipPath = 'inset(0 50% 0 0)';
  handle.style.left = '50%';
  wrap.dataset.side = 'even';
}

/* =========================================================
   4. 앱 초기화 & 상호작용
   ========================================================= */
function setSliderUI() {
  $('#date-slider').value = String(state.index);
}

function applyIndex(i, { fromSlider = false } = {}) {
  state.index = clamp(i, 0, state.records.length - 1);
  applyFigure(state.index);
  renderStats();
  if (!fromSlider) setSliderUI();
}

function play() {
  if (state.playing) { stopPlay(); return; }
  state.playing = true;
  const btn = $('#play');
  btn.classList.add('playing');
  btn.textContent = '■ 재생 중지';
  const n = state.records.length;
  if (n < 2) return;

  // 0부터 시작해서 마지막까지 (모습이 바뀌지 않는 구간은 짧게)
  const seq = [];
  for (let i = 0; i < n - 1; i++) {
    const a = figureOpacities(i), b = figureOpacities(i + 1);
    const moving = a.some((v, k) => Math.abs((b[k] ?? 0) - v) > 0.01);
    seq.push({ from: i, to: i + 1, dur: moving ? 2600 : 700, hold: moving ? 1000 : 350 });
  }
  let p = 0, t0 = performance.now();

  const step = () => {
    if (!state.playing) return;
    const seg = seq[p];
    if (!seg) { stopPlay(); applyIndex(n - 1); return; }
    const el = performance.now() - t0;
    const elc = Math.max(0, el);
    if (elc < seg.dur) {
      const f = easeInOut(elc / seg.dur);
      state.index = seg.from + (seg.to - seg.from) * f;
      applyFigure(state.index);
      renderStats();
      setSliderUI();
      requestAnimationFrame(step);
    } else if (el < seg.dur + seg.hold) {
      state.index = seg.to;
      applyFigure(state.index);
      renderStats();
      setSliderUI();
      requestAnimationFrame(step);
    } else {
      p++;
      t0 = performance.now();
      requestAnimationFrame(step);
    }
  };
  // 시작 지점
  applyIndex(0);
  t0 = performance.now() + 260;
  requestAnimationFrame(step);
}

function stopPlay() {
  const wasPlaying = state.playing;
  state.playing = false;
  const btn = $('#play');
  btn.classList.remove('playing');
  btn.textContent = '▶ 변화 과정 보기';
  // 재생 중이었다면 가장 가까운 기록으로 정렬
  if (wasPlaying) applyIndex(Math.round(state.index));
}

function switchMode(mode) {
  state.mode = mode;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === mode));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${mode}`));
  /* 탭을 바꾸면 중간이 아니라 새 화면 맨 위부터 열리게 (v78) */
  window.scrollTo({ top: 0 });
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ---- add record ---- */
function initSheet() {
  const backdrop = $('#sheet-backdrop');
  const form = $('#record-form');
  const todayISO = () => {
    const d = new Date();
    const p2 = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  };
  const open = () => {
    backdrop.classList.remove('hidden');
    form.reset();
    form.elements.date.value = todayISO();
  };
  const close = () => backdrop.classList.add('hidden');

  $('#add-btn').addEventListener('click', open);
  $('#sheet-close').addEventListener('click', close);
  backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });

  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    const num = k => (fd.get(k) === '' || fd.get(k) == null ? null : Number(fd.get(k)));
    const rec = {
      id: 'local-' + Date.now(),
      date: fd.get('date'),
      weight: num('weight'),
      skeletalMuscle: num('skeletalMuscle'),
      bodyFatPct: num('bodyFatPct'),
      bodyFatMass: num('bodyFatMass'),
      bmi: num('bmi'),
      score: num('score'),
      waistRatio: num('waistRatio'),
      visceralFat: num('visceralFat'),
      bmr: num('bmr'),
      local: true,
    };
    if (!rec.date || rec.weight == null || rec.skeletalMuscle == null || rec.bodyFatPct == null) {
      toast('측정일·체중·골격근량·체지방률은 꼭 필요합니다');
      return;
    }
    /* 비워 둔 항목은 화면 수치가 추정 계산되므로 data.json 기록처럼 "추정" 배지를 붙인다 (v78) */
    rec.estimated = {
      bodyFatMass: rec.bodyFatMass == null,
      bmi: rec.bmi == null,
      score: rec.score == null,
      waistRatio: rec.waistRatio == null,
      visceralFat: rec.visceralFat == null,
    };
    const local = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    local.push(rec);
    localStorage.setItem(STORE_KEY, JSON.stringify(local));
    close();
    initData(rec.id);
    toast('기록을 저장했습니다');
  });

  $('#record-list').addEventListener('click', e => {
    const btn = e.target.closest('[data-del]');
    if (!btn) return;
    const id = btn.dataset.del;
    const local = JSON.parse(localStorage.getItem(STORE_KEY) || '[]').filter(r => r.id !== id);
    localStorage.setItem(STORE_KEY, JSON.stringify(local));
    initData();
    toast('삭제했습니다');
  });

  $('#export-btn').addEventListener('click', () => {
    const local = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    if (!local.length) { toast('이 기기에 추가한 기록이 없습니다'); return; }
    const blob = new Blob([JSON.stringify({ records: local }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'inbody-records-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('JSON 파일을 내려받았습니다');
  });
}

/* ---- 운동 동작 크게 보기 모달 ---- */
function initMoveGuide() {
  const backdrop = $('#move-modal');
  if (!backdrop) return;
  const art = $('#mm-art');
  const title = $('#mm-title');
  const reps = $('#mm-reps');
  const desc = $('#mm-desc');
  const link = $('#mm-link');
  let lastTile = null;

  const open = tile => {
    const id = tile.dataset.move;
    const name = tile.dataset.name || id;
    art.innerHTML = moveArt(id);
    title.textContent = name;
    const repsText = tile.dataset.reps || '';
    reps.textContent = repsText;
    reps.style.display = repsText ? '' : 'none';
    desc.textContent = MOVE_GUIDE[id] || '천천히 자세를 확인하며 따라 해 보세요.';
    link.href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(name + ' 운동 자세');
    lastTile = tile;
    backdrop.classList.remove('hidden');
    document.body.classList.add('modal-open');
    $('#mm-close').focus({ preventScroll: true });
  };

  const close = () => {
    if (backdrop.classList.contains('hidden')) return;
    backdrop.classList.add('hidden');
    document.body.classList.remove('modal-open');
    if (lastTile && lastTile.focus) lastTile.focus({ preventScroll: true });
  };

  $('#mm-close').addEventListener('click', close);
  backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tile = e.target && e.target.closest ? e.target.closest('.move[data-move], .dp-move[data-move]') : null;
    if (!tile) return;
    e.preventDefault();
    open(tile);
  });
  document.addEventListener('click', e => {
    const tile = e.target && e.target.closest ? e.target.closest('.move[data-move], .dp-move[data-move]') : null;
    if (tile) open(tile);
  });
}

async function initData(focusId) {
  await loadRecords();
  refreshUI();
  let idx = defaultIndex();
  if (focusId) {
    const found = state.records.findIndex(r => r.id === focusId);
    if (found >= 0) idx = found;
  }
  state.index = idx;
  setSliderUI();
  renderStats();
  applyFigure(state.index);
}

async function init() {
  await loadRecords();
  initData();
  initCompare();
  initSheet();
  initMoveGuide();
  renderChartTabs();
  observeChart();
  renderChart();

  document.querySelectorAll('.tab').forEach(t =>
    t.addEventListener('click', () => switchMode(t.dataset.tab)));

  $('#date-slider').addEventListener('input', e => {
    const v = Number(e.target.value);
    stopPlay();
    applyIndex(v, { fromSlider: true });
  });
  $('#play').addEventListener('click', play);

  // 체형 이미지 준비되면 로더 숨김
  const figs = [...document.querySelectorAll('.figure-img')];
  Promise.all(figs.map(img => (img.complete && img.naturalWidth
    ? Promise.resolve()
    : new Promise(res => { img.addEventListener('load', res, { once: true }); img.addEventListener('error', res, { once: true }); }))))
    .then(() => {
      $('#loader').classList.add('hidden');
      figs.forEach(img => img.decode && img.decode().catch(() => {}));
    });

  // 첫 화면
  applyFigure(state.index);

  // PWA
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
