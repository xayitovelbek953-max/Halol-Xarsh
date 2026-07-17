/* ============================================================
   Local storage polyfill
   ------------------------------------------------------------
   Bu ilova dastlab "window.storage" nomli maxsus API mavjud
   bo'lgan muhitda yozilgan edi. Oddiy brauzerda yoki GitHub
   Pages'da bunday API yo'q, shuning uchun quyidagi kod xuddi
   shu interfeysni brauzerning o'zidagi localStorage yordamida
   qayta yaratadi. Natijada pastdagi barcha kod o'zgarishsiz
   ishlayveradi va ma'lumotlar shu qurilma/brauzerda saqlanadi.
   ============================================================ */
(function () {
  if (window.storage) return; // boshqa muhit allaqachon taqdim etgan bo'lsa, ustidan yozmaymiz

  function ok(obj) { return Promise.resolve(obj); }
  function fail() { return Promise.resolve(null); }

  window.storage = {
    get: function (key, shared) {
      try {
        var v = localStorage.getItem(key);
        return ok(v === null ? null : { key: key, value: v, shared: !!shared });
      } catch (e) {
        return fail();
      }
    },
    set: function (key, value, shared) {
      try {
        localStorage.setItem(key, value);
        return ok({ key: key, value: value, shared: !!shared });
      } catch (e) {
        return fail();
      }
    },
    delete: function (key, shared) {
      try {
        localStorage.removeItem(key);
        return ok({ key: key, deleted: true, shared: !!shared });
      } catch (e) {
        return fail();
      }
    },
    list: function (prefix, shared) {
      try {
        var keys = [];
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (!prefix || k.indexOf(prefix) === 0) keys.push(k);
        }
        return ok({ keys: keys, prefix: prefix, shared: !!shared });
      } catch (e) {
        return fail();
      }
    }
  };
})();

/* ============ Storage keys ============ */
var DEBTS_KEY = 'qarzlar-royxati';
var SETTINGS_KEY = 'ilova-sozlamalari';
var UZ_MONTHS = ['yanvar','fevral','mart','aprel','may','iyun','iyul','avgust','sentabr','oktabr','noyabr','dekabr'];
var UZ_WEEKDAYS_SHORT = ['Du','Se','Ch','Pa','Ju','Sh','Ya'];

/* ============ State ============ */
var state = {
  screen: 'loading',
  debts: [],
  settings: { pinHash: null, onboarded: false },
  pinInput: '',
  pinMode: null,
  pinFirstEntry: '',
  pinError: false,
  confirmWipe: false,
  editingId: null,
  formDraft: { direction: 'credit', name: '', amount: '', date: '', deadline: '', note: '' },
  formErrors: {},
  datePicker: { open:false, field:null, viewYear:null, viewMonth:null },
  filter: 'faol',
  searchQuery: '',
  modalId: null,
  modalConfirmDelete: false,
  settingsOpen: false,
  toast: null
};
var toastTimer = null;

/* ============ Helpers ============ */
function todayISO(){ var d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function makeId(){ return 'd'+Date.now().toString(36)+Math.random().toString(36).slice(2,8); }
function formatSum(n){ n = Math.round(Number(n)||0); return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g,' '); }
function daysBetween(aISO,bISO){ var a=new Date(aISO+'T00:00:00'); var b=new Date(bISO+'T00:00:00'); return Math.round((b-a)/86400000); }
function humanDeadline(deadlineISO){
  var d = daysBetween(todayISO(), deadlineISO);
  if (d===0) return {text:'Bugun', urgent:true};
  if (d===1) return {text:'Ertaga', urgent:true};
  if (d<0) return {text:Math.abs(d)+' kun o\u2019tdi', urgent:true};
  if (d<=3) return {text:d+' kun qoldi', urgent:true};
  var dt = new Date(deadlineISO+'T00:00:00');
  return {text: dt.getDate()+'-'+UZ_MONTHS[dt.getMonth()], urgent:false};
}
function isOverdue(d){ return d.status==='active' && daysBetween(todayISO(), d.deadline) < 0; }
function isDueTodayOrOverdue(d){ return d.status==='active' && daysBetween(todayISO(), d.deadline) <= 0; }
function escapeHtml(s){ return String(s==null?'':s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }

/* ============ Date-picker helpers ============ */
function formatDateDisplay(iso){
  if (!iso) return '';
  var p = iso.split('-');
  return p[2]+'.'+p[1]+'.'+p[0];
}
function daysInMonth(y,m){ return new Date(y, m+1, 0).getDate(); }
function isoFromParts(y,m,d){ return y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0'); }
function buildCalendarGrid(year, month){
  var firstJsDay = new Date(year, month, 1).getDay();
  var mondayIndex = (firstJsDay+6)%7;
  var totalThis = daysInMonth(year, month);
  var prevMonth = month===0?11:month-1;
  var prevYear = month===0?year-1:year;
  var totalPrev = daysInMonth(prevYear, prevMonth);
  var cells = [];
  for (var i=0;i<mondayIndex;i++){
    var pd = totalPrev - mondayIndex + 1 + i;
    cells.push({day:pd, outside:true, iso:isoFromParts(prevYear, prevMonth, pd)});
  }
  for (var d=1; d<=totalThis; d++){
    cells.push({day:d, outside:false, iso:isoFromParts(year, month, d)});
  }
  var nextMonth = month===11?0:month+1;
  var nextYear = month===11?year+1:year;
  var trailing = cells.length%7===0 ? 0 : (7-cells.length%7);
  for (var j=1;j<=trailing;j++){
    cells.push({day:j, outside:true, iso:isoFromParts(nextYear, nextMonth, j)});
  }
  return cells;
}
function resetDatePicker(){ state.datePicker = {open:false, field:null, viewYear:null, viewMonth:null}; }

async function hashPin(pin){
  try{
    if (window.crypto && window.crypto.subtle){
      var enc = new TextEncoder().encode('qd-salt-'+pin);
      var buf = await crypto.subtle.digest('SHA-256', enc);
      return Array.from(new Uint8Array(buf)).map(function(b){return b.toString(16).padStart(2,'0');}).join('');
    }
  }catch(e){}
  var h=0, s='qd-salt-'+pin;
  for (var i=0;i<s.length;i++){ h=(h*31+s.charCodeAt(i))|0; }
  return 'fb'+Math.abs(h).toString(16);
}

/* ============ Storage I/O ============ */
async function loadAll(){
  try{
    var r = await window.storage.get(DEBTS_KEY, false);
    state.debts = r ? JSON.parse(r.value) : [];
  }catch(e){ state.debts = []; }
  try{
    var s = await window.storage.get(SETTINGS_KEY, false);
    state.settings = s ? JSON.parse(s.value) : { pinHash: null, onboarded: false };
  }catch(e){ state.settings = { pinHash: null, onboarded: false }; }
}
async function saveDebts(){
  try{ await window.storage.set(DEBTS_KEY, JSON.stringify(state.debts), false); }catch(e){ console.error('save debts failed', e); }
}
async function saveSettings(){
  try{ await window.storage.set(SETTINGS_KEY, JSON.stringify(state.settings), false); }catch(e){ console.error('save settings failed', e); }
}

/* ============ Derived data ============ */
function getTotals(){
  var credit=0, debit=0;
  state.debts.forEach(function(d){ if(d.status==='active'){ if(d.direction==='credit') credit+=d.amount; else debit+=d.amount; } });
  return {credit:credit, debit:debit};
}
function getRecent(){
  return state.debts.filter(function(d){return d.status==='active';}).sort(function(a,b){return b.createdAt-a.createdAt;}).slice(0,8);
}
function getUrgent(){
  return state.debts.filter(isDueTodayOrOverdue).sort(function(a,b){return a.deadline.localeCompare(b.deadline);});
}
function getFiltered(){
  var list = state.debts.slice();
  if (state.filter==='faol') list = list.filter(function(d){return d.status==='active';});
  else if (state.filter==='yopilgan') list = list.filter(function(d){return d.status==='closed';});
  else if (state.filter==='muddati-otgan') list = list.filter(isOverdue);
  if (state.searchQuery.trim()){
    var q = state.searchQuery.trim().toLowerCase();
    list = list.filter(function(d){return d.name.toLowerCase().indexOf(q)!==-1;});
  }
  return list.sort(function(a,b){return b.createdAt-a.createdAt;});
}
function getRecentNames(){
  var seen = {}, out = [];
  state.debts.slice().sort(function(a,b){return b.createdAt-a.createdAt;}).forEach(function(d){
    var key = d.name.trim().toLowerCase();
    if (key && !seen[key]){ seen[key]=true; out.push(d.name.trim()); }
  });
  return out.slice(0,6);
}
function findDebt(id){ return state.debts.find(function(d){return d.id===id;}); }

/* ============ Analytics helpers ============ */
function getMonthlyReport(){
  var now = new Date();
  var y = now.getFullYear(), m = now.getMonth();
  var received=0, repaid=0, receivedCount=0, repaidCount=0;
  state.debts.forEach(function(d){
    if (d.status==='closed' && d.closedAt){
      var cd = new Date(d.closedAt);
      if (cd.getFullYear()===y && cd.getMonth()===m){
        if (d.direction==='credit'){ received+=d.amount; receivedCount++; }
        else { repaid+=d.amount; repaidCount++; }
      }
    }
  });
  var monthName = UZ_MONTHS[m].charAt(0).toUpperCase()+UZ_MONTHS[m].slice(1);
  return {
    received:received, repaid:repaid, receivedCount:receivedCount, repaidCount:repaidCount,
    net: received-repaid, monthLabel: monthName+' '+y
  };
}
function getPersonStats(direction, limit){
  limit = limit || 5;
  var map = {};
  state.debts.forEach(function(d){
    if (d.direction!==direction) return;
    var key = d.name.trim();
    if (!key) return;
    if (!map[key]) map[key] = {name:key, total:0, count:0};
    map[key].total += d.amount;
    map[key].count += 1;
  });
  var arr = Object.keys(map).map(function(k){ return map[k]; });
  arr.sort(function(a,b){ return b.total-a.total; });
  var top = arr.slice(0, limit);
  var rest = arr.slice(limit);
  var restTotal = rest.reduce(function(s,x){ return s+x.total; }, 0);
  return { top:top, restCount:rest.length, restTotal:restTotal, max: top.length ? top[0].total : 0 };
}

/* ============ Icons ============ */
var ICON_BACK = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';
var ICON_PLUS = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
var ICON_HISTORY = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M3 12h18M3 18h12"/></svg>';
var ICON_SEARCH = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>';
var ICON_GEAR = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 005 15a1.65 1.65 0 00-1.51-1H3.5a2 2 0 010-4h.09A1.65 1.65 0 005 8.6a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.6a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019 8.6a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>';
var ICON_LOCK = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>';
var ICON_CHART = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V11M12 20V4M20 20v-7"/></svg>';
var ICON_CHEVRON_LEFT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';
var ICON_CHEVRON_RIGHT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>';
var ICON_CALENDAR = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>';

/* ============ Row rendering (shared by dashboard + history) ============ */
function renderDebtRow(d){
  var due = humanDeadline(d.deadline);
  var dueClass = d.status==='closed' ? 'closed-label' : (due.urgent ? 'urgent' : '');
  var dueText = d.status==='closed' ? 'Yopilgan' : due.text;
  var initial = escapeHtml((d.name||'?').trim().charAt(0).toUpperCase() || '?');
  var actionHtml, actionClass;
  if (d.status==='active'){ actionHtml = '✅<br>Yopish'; actionClass=''; }
  else { actionHtml = '↩️<br>Ochish'; actionClass='reopen'; }
  return ''+
  '<div class="row-wrap">'+
    '<div class="row-action '+actionClass+'" data-act="row-swipe-action" data-id="'+d.id+'">'+actionHtml+'</div>'+
    '<div class="debt-row '+d.direction+'" data-id="'+d.id+'" data-act="row-tap">'+
      '<div class="debt-avatar">'+initial+'</div>'+
      '<div class="debt-info">'+
        '<div class="debt-name">'+escapeHtml(d.name)+'</div>'+
        '<div class="debt-due '+dueClass+'">'+dueText+'</div>'+
      '</div>'+
      '<div class="debt-amount">'+formatSum(d.amount)+' so\u2019m</div>'+
    '</div>'+
  '</div>';
}

/* ============ Screen: Lock / Setup ============ */
function renderLockOrSetup(mode){
  var isSetup = mode==='setup';
  var title = isSetup ? 'PIN kod o\u2019rnating' : 'Qarz Daftari';
  var sub = isSetup ? 'Qarzlaringiz nozik ma\u2019lumot, shuning uchun 4 xonali PIN bilan himoyalang.' : 'Davom etish uchun PIN kodni kiriting';
  if (isSetup && state.pinMode==='setup-2') sub = 'PIN kodni tasdiqlash uchun qayta kiriting';
  var dotsHtml = '';
  for (var i=0;i<4;i++){
    var filled = i < state.pinInput.length;
    dotsHtml += '<div class="pin-dot '+(filled?'filled':'')+' '+(state.pinError?'error':'')+'"></div>';
  }
  var errMsg = state.pinError ? (isSetup ? 'PIN kodlar mos kelmadi, qaytadan urinib ko\u2019ring' : 'Noto\u2019g\u2019ri PIN kod') : '';
  var keys = ['1','2','3','4','5','6','7','8','9','','0','back'];
  var keypadHtml = '<div class="keypad">' + keys.map(function(k){
    if (k==='') return '<div class="key ghost"></div>';
    if (k==='back') return '<button class="key ghost" data-act="pin-back">\u232B</button>';
    return '<button class="key" data-act="pin-digit" data-digit="'+k+'">'+k+'</button>';
  }).join('') + '</div>';

  var footerHtml = '';
  if (isSetup && state.pinMode==='setup-1' && !state.confirmWipe){
    footerHtml = '<button class="link-btn" data-act="skip-pin">Hozircha o\u2019tkazib yuborish</button>';
  } else if (!isSetup && !state.confirmWipe){
    footerHtml = '<button class="link-btn" data-act="forgot-pin">PIN kodni unutdingizmi?</button>';
  }
  if (state.confirmWipe){
    footerHtml = '<div class="wipe-confirm"><p>Bu PIN kodni va barcha saqlangan qarzlarni butunlay o\u2019chiradi. Bu amalni qaytarib bo\u2019lmaydi.</p><div class="row"><button class="no" data-act="cancel-wipe">Bekor qilish</button><button class="yes" data-act="confirm-wipe">Ha, o\u2019chirish</button></div></div>';
  }

  return '<div class="screen '+(state.screen===mode?'active':'')+' lock-wrap" id="screen-'+mode+'">'+
    '<div class="lock-logo">'+ICON_LOCK+'</div>'+
    '<h2 class="lock-title">'+title+'</h2>'+
    '<p class="lock-sub">'+sub+'</p>'+
    '<div class="pin-dots">'+dotsHtml+'</div>'+
    '<div class="pin-error-msg">'+errMsg+'</div>'+
    (state.confirmWipe ? '' : keypadHtml)+
    footerHtml+
  '</div>';
}

/* ============ Screen: Dashboard ============ */
function renderDashboard(){
  var totals = getTotals();
  var recent = getRecent();
  var urgent = getUrgent();
  var lockBtn = state.settings.pinHash ? '<button class="icon-btn" data-act="lock-now" aria-label="Qulflash">'+ICON_LOCK.replace('width="26" height="26"','width="17" height="17"')+'</button>' : '';

  var alertHtml = '';
  if (urgent.length){
    alertHtml = '<div class="alert-banner" data-act="goto-history-overdue">'+
      '<div class="ab-head"><span class="dot"></span> Bugun / muddati o\u2019tgan qarzlar ('+urgent.length+')</div>'+
      urgent.slice(0,3).map(function(d){
        return '<div class="ab-item"><b>'+escapeHtml(d.name)+'</b> \u2014 '+formatSum(d.amount)+' so\u2019m</div>';
      }).join('')+
    '</div>';
  }

  var listHtml;
  if (!state.debts.length){
    listHtml = '<div class="empty-state"><div class="es-title">Hali hech qanday qarz yo\u2019q</div><div class="es-sub">Boshlash uchun pastdagi + tugmasini bosing</div></div>';
  } else if (!recent.length){
    listHtml = '<div class="empty-state"><div class="es-title">Faol qarzlar yo\u2019q</div><div class="es-sub">Barcha qarzlar yopilgan \u2014 yaxshi holat!</div></div>';
  } else {
    listHtml = '<div class="section-label">So\u2019nggi qarzlar</div><div class="debt-list">'+recent.map(renderDebtRow).join('')+'</div>';
  }

  return '<div class="screen '+(state.screen==='dashboard'?'active':'')+'" id="screen-dashboard">'+
    '<div class="topbar"><h1>Qarz Daftari</h1><div class="spacer"></div>'+lockBtn+
      '<button class="icon-btn" data-act="goto-analytics" aria-label="Analitika">'+ICON_CHART+'</button>'+
      '<button class="icon-btn" data-act="goto-settings" aria-label="Sozlamalar">'+ICON_GEAR+'</button>'+
      '<button class="icon-btn" data-act="goto-history" aria-label="Tarix">'+ICON_HISTORY+'</button>'+
    '</div>'+
    '<div class="balance-row">'+
      '<div class="ticket credit"><div class="label">Menga qarz</div><div class="amount">'+formatSum(totals.credit)+'</div><div class="unit">so\u2019m</div></div>'+
      '<div class="ticket debit"><div class="label">Men qarzman</div><div class="amount">'+formatSum(totals.debit)+'</div><div class="unit">so\u2019m</div></div>'+
    '</div>'+
    alertHtml+
    listHtml+
  '</div>';
}

/* ============ Screen: Add / Edit ============ */
function renderDatePicker(){
  var dp = state.datePicker;
  if (!dp.open) return '<div class="datepicker-overlay" id="datepicker-slot"></div>';
  var y = dp.viewYear, m = dp.viewMonth;
  var monthLabel = UZ_MONTHS[m].charAt(0).toUpperCase()+UZ_MONTHS[m].slice(1)+' '+y;
  var cells = buildCalendarGrid(y, m);
  var selectedVal = state.formDraft[dp.field] || '';
  var todayStr = todayISO();

  var weekdaysHtml = '<div class="dp-weekdays">'+UZ_WEEKDAYS_SHORT.map(function(w){ return '<span>'+w+'</span>'; }).join('')+'</div>';
  var daysHtml = '<div class="dp-days">'+cells.map(function(c){
    var classes = [];
    if (c.outside) classes.push('outside');
    var isSelected = c.iso===selectedVal;
    if (isSelected) classes.push('selected');
    if (c.iso===todayStr && !isSelected) classes.push('today');
    return '<div class="dp-day"><button type="button" class="'+classes.join(' ')+'" data-act="pick-date" data-date="'+c.iso+'">'+c.day+'</button></div>';
  }).join('')+'</div>';

  return '<div class="datepicker-overlay active" id="datepicker-slot">'+
      '<div class="datepicker-card" data-act="stop">'+
        '<div class="dp-head">'+
          '<button type="button" class="dp-nav-btn" data-act="dp-prev-month">'+ICON_CHEVRON_LEFT+'</button>'+
          '<div class="dp-month-label">'+monthLabel+'</div>'+
          '<button type="button" class="dp-nav-btn" data-act="dp-next-month">'+ICON_CHEVRON_RIGHT+'</button>'+
        '</div>'+
        weekdaysHtml+
        daysHtml+
      '</div>'+
    '</div>';
}

function renderAdd(){
  var editing = state.editingId ? findDebt(state.editingId) : null;
  var title = editing ? 'Qarzni tahrirlash' : 'Yangi qarz';
  var d = state.formDraft;
  var names = getRecentNames();
  var errs = state.formErrors;
  var dp = state.datePicker;

  var chipsHtml = names.length ? ('<div class="suggest-label">Oxirgi ishlatilganlar</div><div class="name-suggestions">'+
    names.map(function(n){ return '<button class="chip" data-act="suggest-name" data-name="'+escapeHtml(n)+'">'+escapeHtml(n)+'</button>'; }).join('')+
    '</div>') : '';

  return '<div class="screen '+(state.screen==='add'?'active':'')+'" id="screen-add">'+
    '<div class="topbar with-back">'+
      '<button class="icon-btn" data-act="back-from-add">'+ICON_BACK+'</button>'+
      '<h1>'+title+'</h1>'+
    '</div>'+
    (dp.open ? '<div class="datepicker-backdrop" data-act="close-date-picker"></div>' : '')+
    '<div class="direction-toggle">'+
      '<button class="'+(d.direction==='debit'?'active debit':'')+'" data-act="set-direction" data-dir="debit">\uD83D\uDD34 Men oldim</button>'+
      '<button class="'+(d.direction==='credit'?'active credit':'')+'" data-act="set-direction" data-dir="credit">\uD83D\uDFE2 Men berdim</button>'+
    '</div>'+
    '<div class="field">'+
      '<label>Ism</label>'+
      '<input type="text" id="f-name" placeholder="Masalan: Alisher" value="'+escapeHtml(d.name)+'" data-act="sync-field" data-field="name">'+
      (errs.name ? '<div class="err">'+errs.name+'</div>' : '')+
      chipsHtml+
    '</div>'+
    '<div class="field">'+
      '<label>Summa</label>'+
      '<input type="text" inputmode="numeric" id="f-amount" placeholder="0" value="'+(d.amount?formatSum(d.amount):'')+'" data-act="sync-amount">'+
      (errs.amount ? '<div class="err">'+errs.amount+'</div>' : '')+
    '</div>'+
    '<div class="date-fields-wrap">'+
      '<div class="field-row">'+
        '<div class="field"><label>Sana</label>'+
          '<button type="button" class="date-field-btn '+(!d.date?'placeholder':'')+' '+(dp.open && dp.field==='date'?'open':'')+'" data-act="open-date-picker" data-field="date">'+
            '<span>'+(d.date?formatDateDisplay(d.date):'Kun tanlang')+'</span>'+
            '<span class="cal-icon">'+ICON_CALENDAR+'</span>'+
          '</button>'+
        '</div>'+
        '<div class="field"><label>Muddat</label>'+
          '<button type="button" class="date-field-btn '+(!d.deadline?'placeholder':'')+' '+(dp.open && dp.field==='deadline'?'open':'')+'" data-act="open-date-picker" data-field="deadline">'+
            '<span>'+(d.deadline?formatDateDisplay(d.deadline):'Kun tanlang')+'</span>'+
            '<span class="cal-icon">'+ICON_CALENDAR+'</span>'+
          '</button>'+
          (errs.deadline ? '<div class="err">'+errs.deadline+'</div>' : '')+
        '</div>'+
      '</div>'+
      renderDatePicker()+
    '</div>'+
    '<div class="field">'+
      '<label>Izoh (ixtiyoriy)</label>'+
      '<input type="text" id="f-note" placeholder="Qisqa izoh..." value="'+escapeHtml(d.note)+'" data-act="sync-field" data-field="note">'+
    '</div>'+
    '<div class="form-footer">'+
      '<button class="btn-primary '+(d.direction==='credit'?'credit':'debit')+'" data-act="'+(editing?'update-debt':'save-debt')+'">'+(editing?'Yangilash':'Saqlash')+'</button>'+
    '</div>'+
  '</div>';
}

/* ============ Screen: History ============ */
function renderHistoryList(){
  var list = getFiltered();
  if (!list.length){
    return '<div class="empty-state"><div class="es-title">Hech narsa topilmadi</div><div class="es-sub">Boshqa filtr yoki qidiruvni sinab ko\u2019ring</div></div>';
  }
  return '<div class="debt-list">'+list.map(renderDebtRow).join('')+'</div>';
}
function renderHistory(){
  var filters = [['barchasi','Barchasi'],['faol','Faol'],['yopilgan','Yopilgan'],['muddati-otgan','Muddati o\u2019tgan']];
  return '<div class="screen '+(state.screen==='history'?'active':'')+'" id="screen-history">'+
    '<div class="topbar with-back">'+
      '<button class="icon-btn" data-act="goto-dashboard">'+ICON_BACK+'</button>'+
      '<h1>Tarix</h1>'+
    '</div>'+
    '<div class="search-wrap"><span class="search-icon">'+ICON_SEARCH+'</span><input type="text" id="f-search" placeholder="Ism bo\u2019yicha qidirish" value="'+escapeHtml(state.searchQuery)+'" data-act="sync-search"></div>'+
    '<div class="filter-tabs">'+filters.map(function(f){
      return '<button class="'+(state.filter===f[0]?'active':'')+'" data-act="set-filter" data-filter="'+f[0]+'">'+f[1]+'</button>';
    }).join('')+'</div>'+
    '<div id="history-list-container">'+renderHistoryList()+'</div>'+
  '</div>';
}

/* ============ Screen: Analitika (Analytics) ============ */
function renderMonthlyReportCard(){
  var r = getMonthlyReport();
  var netColor = r.net>=0 ? 'var(--credit-text)' : 'var(--debit-text)';
  var netSign = r.net>=0 ? '+' : '\u2212';
  return '<div class="monthly-card">'+
    '<div class="monthly-head">\uD83D\uDCC5 '+r.monthLabel+' oyi hisoboti</div>'+
    '<div class="monthly-stats">'+
      '<div class="monthly-stat credit">'+
        '<div class="ms-label">Qaytarib olindi</div>'+
        '<div class="ms-value">'+formatSum(r.received)+' <span class="unit">so\u2019m</span></div>'+
        '<div class="ms-count">'+r.receivedCount+' ta qarz yopildi</div>'+
      '</div>'+
      '<div class="monthly-stat debit">'+
        '<div class="ms-label">To\u2019lab berildi</div>'+
        '<div class="ms-value">'+formatSum(r.repaid)+' <span class="unit">so\u2019m</span></div>'+
        '<div class="ms-count">'+r.repaidCount+' ta qarz yopildi</div>'+
      '</div>'+
    '</div>'+
    '<div class="monthly-net">Oy natijasi: <b style="color:'+netColor+'">'+netSign+formatSum(Math.abs(r.net))+' so\u2019m</b></div>'+
  '</div>';
}
function renderDonutChart(){
  var totals = getTotals();
  var credit = totals.credit, debit = totals.debit;
  var sum = credit+debit;
  var r=48, cx=64, cy=64, circumference = 2*Math.PI*r;
  var creditLen=0, debitLen=0, debitOffset=0;
  if (sum>0){
    creditLen = (credit/sum)*circumference;
    debitLen = (debit/sum)*circumference;
    debitOffset = -creditLen;
  }
  var net = credit-debit;
  var netColor = net>=0 ? 'var(--credit-text)' : 'var(--debit-text)';
  var netSign = net>=0 ? '+' : '\u2212';
  var segmentsHtml = sum>0 ? (
    '<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="none" stroke="var(--credit-deep)" stroke-width="15" stroke-dasharray="'+creditLen+' '+circumference+'" stroke-dashoffset="0" transform="rotate(-90 '+cx+' '+cy+')"/>'+
    '<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="none" stroke="var(--debit-deep)" stroke-width="15" stroke-dasharray="'+debitLen+' '+circumference+'" stroke-dashoffset="'+debitOffset+'" transform="rotate(-90 '+cx+' '+cy+')"/>'
  ) : '';
  var svg = '<svg width="128" height="128" viewBox="0 0 128 128">'+
      '<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="none" stroke="var(--surface-2)" stroke-width="15"/>'+
      segmentsHtml+
      '<text x="'+cx+'" y="'+(cy-3)+'" text-anchor="middle" font-family="Manrope, sans-serif" font-size="8.5" fill="var(--ink-faint)" font-weight="700" letter-spacing="0.5">SOF BALANS</text>'+
      '<text x="'+cx+'" y="'+(cy+15)+'" text-anchor="middle" font-family="Fraunces, serif" font-size="14.5" fill="'+netColor+'" font-weight="600">'+netSign+formatSum(Math.abs(net))+'</text>'+
    '</svg>';
  return '<div class="chart-card"><div class="donut-wrap">'+svg+
    '<div class="donut-legend">'+
      '<div class="legend-item"><span class="dot credit-dot"></span>Menga qarz \u2014 <b>'+formatSum(credit)+' so\u2019m</b></div>'+
      '<div class="legend-item"><span class="dot debit-dot"></span>Men qarzman \u2014 <b>'+formatSum(debit)+' so\u2019m</b></div>'+
    '</div>'+
  '</div></div>';
}
function renderPersonBars(stats, directionClass){
  if (!stats.top.length){
    return '<div class="empty-state" style="margin:0 20px 14px;padding:22px 16px;"><div class="es-sub">Hali ma\u2019lumot yo\u2019q</div></div>';
  }
  var max = stats.max || 1;
  var itemsHtml = stats.top.map(function(p){
    var pct = Math.max(4, Math.round((p.total/max)*100));
    return '<div class="bar-item">'+
      '<div class="bar-row"><span class="bar-name">'+escapeHtml(p.name)+'</span><span class="bar-amount">'+formatSum(p.total)+' so\u2019m</span></div>'+
      '<div class="bar-track"><div class="bar-fill '+directionClass+'" style="width:'+pct+'%"></div></div>'+
    '</div>';
  }).join('');
  var moreHtml = stats.restCount>0 ? '<div class="bar-more">va yana '+stats.restCount+' kishi \u2014 jami '+formatSum(stats.restTotal)+' so\u2019m</div>' : '';
  return '<div class="bar-list">'+itemsHtml+moreHtml+'</div>';
}
function renderAnalytics(){
  var givenStats = getPersonStats('credit', 5);
  var takenStats = getPersonStats('debit', 5);
  var noDataAtAll = !state.debts.length;

  var body;
  if (noDataAtAll){
    body = '<div class="empty-state"><div class="es-title">Hali ma\u2019lumot yo\u2019q</div><div class="es-sub">Qarz qo\u2019shsangiz, shu yerda statistikani ko\u2019rasiz</div></div>';
  } else {
    body = renderMonthlyReportCard()+
      '<div class="section-label">Umumiy balans</div>'+
      renderDonutChart()+
      '<div class="section-label">Kimga qancha berdingiz</div>'+
      renderPersonBars(givenStats, 'credit')+
      '<div class="section-label">Kimdan qancha oldingiz</div>'+
      renderPersonBars(takenStats, 'debit');
  }

  return '<div class="screen '+(state.screen==='analytics'?'active':'')+'" id="screen-analytics">'+
    '<div class="topbar with-back">'+
      '<button class="icon-btn" data-act="goto-dashboard">'+ICON_BACK+'</button>'+
      '<h1>Analitika</h1>'+
    '</div>'+
    '<div class="analytics-body">'+body+'</div>'+
  '</div>';
}

/* ============ FAB ============ */
function renderFab(){
  return '<button class="fab '+(state.screen==='dashboard'?'':'hidden')+'" data-act="goto-add" aria-label="Qarz qo\u2019shish">'+ICON_PLUS+'</button>';
}

/* ============ Modal (debt detail) ============ */
function renderModal(){
  var open = !!state.modalId;
  var d = open ? findDebt(state.modalId) : null;
  if (!d){
    return '<div class="modal-overlay" id="modal-overlay" data-act="close-modal"></div>';
  }
  var due = humanDeadline(d.deadline);
  var dirLabel = d.direction==='credit' ? 'Sizga qarzdor' : 'Siz qarzdorsiz';
  var dt = new Date(d.date+'T00:00:00');
  var dlDt = new Date(d.deadline+'T00:00:00');
  var dateStr = dt.getDate()+'-'+UZ_MONTHS[dt.getMonth()]+', '+dt.getFullYear();
  var deadlineStr = dlDt.getDate()+'-'+UZ_MONTHS[dlDt.getMonth()]+', '+dlDt.getFullYear();

  var actionsHtml;
  if (state.modalConfirmDelete){
    actionsHtml = '<div class="wipe-confirm" style="margin-top:6px;"><p>Rostdan o\u2019chirilsinmi? Bu amalni qaytarib bo\u2019lmaydi.</p><div class="row"><button class="no" data-act="modal-delete-cancel">Bekor qilish</button><button class="yes" data-act="modal-delete-confirm" data-id="'+d.id+'">Ha, o\u2019chirish</button></div></div>';
  } else if (d.status==='active'){
    actionsHtml = ''+
      '<button class="btn-primary '+(d.direction==='credit'?'credit':'debit')+'" data-act="modal-close-debt" data-id="'+d.id+'">\u2705 Qarz uzildi</button>'+
      '<button class="btn-secondary" data-act="modal-edit-debt" data-id="'+d.id+'">\u270F\uFE0F Tahrirlash</button>'+
      '<button class="btn-text-danger" data-act="modal-delete-request">\uD83D\uDDD1 O\u2019chirish</button>';
  } else {
    actionsHtml = ''+
      '<button class="btn-primary gold" data-act="modal-reopen-debt" data-id="'+d.id+'">\u21A9\uFE0F Qayta ochish</button>'+
      '<button class="btn-text-danger" data-act="modal-delete-request">\uD83D\uDDD1 O\u2019chirish</button>';
  }

  return '<div class="modal-overlay active" id="modal-overlay" data-act="close-modal-bg">'+
    '<div class="modal-sheet" data-act="stop">'+
      '<div class="modal-handle"></div>'+
      '<div class="modal-name">'+escapeHtml(d.name)+'</div>'+
      '<div class="modal-direction">'+dirLabel+(d.status==='closed'?' \u00B7 Yopilgan':'')+'</div>'+
      '<div class="modal-amount '+d.direction+'">'+formatSum(d.amount)+' so\u2019m</div>'+
      '<div class="modal-meta">'+
        '<div><b>Sana</b>'+dateStr+'</div>'+
        '<div><b>Muddat</b>'+deadlineStr+(due.urgent && d.status==='active' ? ' ('+due.text+')' : '')+'</div>'+
      '</div>'+
      (d.note ? '<div class="modal-note">'+escapeHtml(d.note)+'</div>' : '')+
      actionsHtml+
    '</div>'+
  '</div>';
}

/* ============ Settings sheet ============ */
function renderSettings(){
  if (!state.settingsOpen) return '';
  var hasPin = !!state.settings.pinHash;
  var hasBg = !!state.settings.bgImage;
  var wipeHtml = state.confirmWipe ? '<div class="wipe-confirm"><p>Barcha qarzlar va sozlamalar butunlay o\u2019chiriladi. Bu amalni qaytarib bo\u2019lmaydi.</p><div class="row"><button class="no" data-act="cancel-wipe-settings">Bekor qilish</button><button class="yes" data-act="confirm-wipe-settings">Ha, tozalash</button></div></div>' : '<button class="btn-text-danger" data-act="request-wipe-settings">Barcha ma\u2019lumotlarni tozalash</button>';

  return '<div class="modal-overlay active" data-act="close-settings-bg">'+
    '<div class="modal-sheet" data-act="stop">'+
      '<div class="modal-handle"></div>'+
      '<div class="modal-name" style="margin-bottom:14px;">Sozlamalar</div>'+
      '<div class="settings-row"><span>PIN kod</span>'+
        (hasPin ? '<button data-act="settings-remove-pin">O\u2019chirish</button>' : '<button data-act="settings-set-pin">O\u2019rnatish</button>')+
      '</div>'+
      '<div class="settings-row">'+
        '<span>Orqa fon rasmi</span>'+
        '<div style="display:flex;gap:8px;">'+
          (hasBg ? '<button data-act="bg-remove">O\u2019chirish</button>' : '')+
          '<button data-act="bg-pick">'+(hasBg?'O\u2019zgartirish':'Rasm tanlash')+'</button>'+
        '</div>'+
      '</div>'+
      '<input type="file" id="bg-file-input" accept="image/*" style="display:none;">'+
      '<div style="height:10px;"></div>'+
      wipeHtml+
    '</div>'+
  '</div>';
}

/* ============ Toast ============ */
function renderToast(){
  if (!state.toast) return '<div class="toast" id="toast-el"></div>';
  return '<div class="toast active" id="toast-el"><span>'+state.toast.msg+'</span>'+(state.toast.undoId?'<button data-act="toast-undo" data-id="'+state.toast.undoId+'">Bekor qilish</button>':'')+'</div>';
}
function showToast(msg, undoId){
  state.toast = {msg:msg, undoId:undoId||null};
  var el = document.getElementById('toast-el');
  if (el){ el.outerHTML = renderToast(); }
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){
    state.toast = null;
    var el2 = document.getElementById('toast-el');
    if (el2) el2.outerHTML = renderToast();
  }, 3200);
}

/* ============ Master render ============ */
function render(){
  var app = document.getElementById('app');
  var html = '';
  html += renderLockOrSetup('setup');
  html += renderLockOrSetup('lock');
  html += renderDashboard();
  html += renderAdd();
  html += renderHistory();
  html += renderAnalytics();
  html += renderFab();
  html += renderModal();
  html += renderSettings();
  html += renderToast();
  app.innerHTML = html;
  attachRowGestures();
  autofocusField();
}
function rerenderHistoryListOnly(){
  var c = document.getElementById('history-list-container');
  if (c) c.innerHTML = renderHistoryList();
  attachRowGestures();
}
function autofocusField(){
  // no forced autofocus (avoids unwanted mobile keyboard pop on navigation)
}

/* ============ Navigation ============ */
function goto(screen){
  state.screen = screen;
  state.modalId = null;
  state.modalConfirmDelete = false;
  render();
}

/* ============ PIN logic ============ */
function resetPinEntry(){ state.pinInput=''; state.pinError=false; }
async function onPinDigit(digit){
  if (state.pinInput.length>=4) return;
  state.pinInput += digit;
  state.pinError = false;
  if (state.pinInput.length===4){
    if (state.screen==='setup'){
      if (state.pinMode==='setup-1'){
        state.pinFirstEntry = state.pinInput;
        state.pinInput='';
        state.pinMode='setup-2';
        render();
        return;
      } else if (state.pinMode==='setup-2'){
        if (state.pinInput===state.pinFirstEntry){
          state.settings.pinHash = await hashPin(state.pinInput);
          state.settings.onboarded = true;
          await saveSettings();
          resetPinEntry();
          state.pinMode=null;
          goto('dashboard');
          return;
        } else {
          state.pinError = true;
          render();
          setTimeout(function(){ state.pinInput=''; state.pinFirstEntry=''; state.pinMode='setup-1'; state.pinError=false; render(); }, 900);
          return;
        }
      }
    } else if (state.screen==='lock'){
      var h = await hashPin(state.pinInput);
      if (h===state.settings.pinHash){
        resetPinEntry();
        goto('dashboard');
        return;
      } else {
        state.pinError = true;
        render();
        setTimeout(function(){ resetPinEntry(); render(); }, 900);
        return;
      }
    }
  }
  render();
}
function onPinBack(){ state.pinInput = state.pinInput.slice(0,-1); state.pinError=false; render(); }

/* ============ Form logic ============ */
function blankDraft(){
  return { direction:'credit', name:'', amount:'', date:todayISO(), deadline:'', note:'' };
}
function openAddScreen(){
  state.editingId = null;
  state.formDraft = blankDraft();
  state.formErrors = {};
  resetDatePicker();
  goto('add');
}
function openEditScreen(id){
  var d = findDebt(id);
  if (!d) return;
  state.editingId = id;
  state.formDraft = { direction:d.direction, name:d.name, amount:String(d.amount), date:d.date, deadline:d.deadline, note:d.note||'' };
  state.formErrors = {};
  state.modalId = null;
  resetDatePicker();
  goto('add');
}
function validateForm(){
  var errs = {};
  var d = state.formDraft;
  if (!d.name || !d.name.trim()) errs.name = 'Ismni kiriting';
  if (!d.amount || Number(d.amount)<=0) errs.amount = 'Summani kiriting';
  if (!d.deadline) errs.deadline = 'Muddatni tanlang';
  else if (d.date && d.deadline < d.date) errs.deadline = 'Muddat sanadan oldin bo\u2019lishi mumkin emas';
  state.formErrors = errs;
  return Object.keys(errs).length===0;
}
async function submitAdd(){
  if (!validateForm()){ render(); return; }
  var d = state.formDraft;
  var debt = {
    id: makeId(), direction: d.direction, name: d.name.trim(), amount: Number(d.amount),
    date: d.date || todayISO(), deadline: d.deadline, note: (d.note||'').trim(),
    status:'active', createdAt: Date.now(), closedAt: null
  };
  state.debts.unshift(debt);
  await saveDebts();
  resetDatePicker();
  goto('dashboard');
  showToast('\u2713 Qo\u2019shildi');
}
async function submitUpdate(){
  if (!validateForm()){ render(); return; }
  var d = state.formDraft;
  var debt = findDebt(state.editingId);
  if (!debt){ goto('dashboard'); return; }
  debt.direction = d.direction; debt.name = d.name.trim(); debt.amount = Number(d.amount);
  debt.date = d.date || todayISO(); debt.deadline = d.deadline; debt.note = (d.note||'').trim();
  await saveDebts();
  state.editingId = null;
  resetDatePicker();
  goto('dashboard');
  showToast('\u2713 Yangilandi');
}

/* ============ Debt actions ============ */
async function closeDebtAction(id){
  var d = findDebt(id);
  if (!d) return;
  d.status='closed'; d.closedAt=Date.now();
  await saveDebts();
  refreshCurrentScreen();
  showToast('\u2713 Yopildi', id);
}
async function reopenDebtAction(id){
  var d = findDebt(id);
  if (!d) return;
  d.status='active'; d.closedAt=null;
  await saveDebts();
  refreshCurrentScreen();
  showToast('\u2713 Qayta ochildi');
}
async function undoClose(id){
  var d = findDebt(id);
  if (!d) return;
  d.status='active'; d.closedAt=null;
  await saveDebts();
  state.toast=null;
  if (toastTimer) clearTimeout(toastTimer);
  refreshCurrentScreen();
}
async function deleteDebtAction(id){
  state.debts = state.debts.filter(function(d){return d.id!==id;});
  await saveDebts();
  state.modalId = null;
  state.modalConfirmDelete = false;
  refreshCurrentScreen();
  showToast('\u2713 O\u2019chirildi');
}
function refreshCurrentScreen(){
  render();
}

/* ============ Gesture handling (swipe to reveal action) ============ */
var gesture = { id:null, startX:0, startY:0, dx:0, dragging:false, el:null };
function closeAnyOpenRow(exceptEl){
  document.querySelectorAll('.debt-row').forEach(function(row){
    if (row!==exceptEl) row.style.transform = 'translateX(0)';
  });
}
function attachRowGestures(){
  document.querySelectorAll('.debt-row').forEach(function(row){
    row.addEventListener('touchstart', onRowTouchStart, {passive:true});
    row.addEventListener('touchmove', onRowTouchMove, {passive:true});
    row.addEventListener('touchend', onRowTouchEnd);
  });
}
function onRowTouchStart(e){
  var t = e.touches[0];
  gesture.id = this.dataset.id;
  gesture.startX = t.clientX; gesture.startY = t.clientY;
  gesture.dx = 0; gesture.dragging=false; gesture.el = this;
  closeAnyOpenRow(this);
}
function onRowTouchMove(e){
  if (!gesture.el) return;
  var t = e.touches[0];
  var dx = t.clientX - gesture.startX;
  var dy = t.clientY - gesture.startY;
  if (!gesture.dragging){
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 6) gesture.dragging = true;
    else if (Math.abs(dy) > Math.abs(dx)) { gesture.el=null; return; }
  }
  if (gesture.dragging){
    var clamped = Math.max(-80, Math.min(0, dx));
    gesture.dx = clamped;
    gesture.el.style.transform = 'translateX('+clamped+'px)';
  }
}
function onRowTouchEnd(e){
  if (!gesture.el) return;
  var el = gesture.el;
  if (gesture.dragging){
    if (gesture.dx < -40) el.style.transform = 'translateX(-80px)';
    else el.style.transform = 'translateX(0)';
  } else {
    // treat as tap
    openModal(gesture.id);
  }
  gesture.el = null; gesture.dragging=false;
}

/* ============ Modal open/close ============ */
function openModal(id){
  state.modalId = id;
  state.modalConfirmDelete = false;
  render();
}
function closeModal(){
  state.modalId = null;
  state.modalConfirmDelete = false;
  render();
}

/* ============ Delegated click handling ============ */
document.addEventListener('DOMContentLoaded', function(){
  var app = document.getElementById('app');
  app.addEventListener('click', onAppClick);
  app.addEventListener('input', onAppInput);
  app.addEventListener('change', onAppInput);
  init();
});

function onAppClick(e){
  var el = e.target.closest('[data-act]');
  if (!el) return;
  var act = el.dataset.act;
  var id = el.dataset.id;

  switch(act){
    case 'stop': break;
    case 'pin-digit': onPinDigit(el.dataset.digit); break;
    case 'pin-back': onPinBack(); break;
    case 'skip-pin': state.settings.pinHash=null; state.settings.onboarded=true; saveSettings(); goto('dashboard'); break;
    case 'forgot-pin': state.confirmWipe = true; render(); break;
    case 'cancel-wipe': state.confirmWipe = false; render(); break;
    case 'confirm-wipe':
      (async function(){
        state.debts = []; state.settings = {pinHash:null, onboarded:false};
        await saveDebts(); await saveSettings();
        state.confirmWipe=false; resetPinEntry(); state.pinFirstEntry=''; state.pinMode='setup-1';
        goto('setup');
      })();
      break;
    case 'goto-add': openAddScreen(); break;
    case 'goto-dashboard': goto('dashboard'); break;
    case 'goto-history': state.filter='faol'; state.searchQuery=''; goto('history'); break;
    case 'goto-analytics': goto('analytics'); break;
    case 'goto-history-overdue': state.filter='muddati-otgan'; state.searchQuery=''; goto('history'); break;
    case 'goto-settings': state.settingsOpen = true; render(); break;
    case 'close-settings-bg': state.settingsOpen=false; state.confirmWipe=false; render(); break;
    case 'lock-now': resetPinEntry(); goto('lock'); break;
    case 'back-from-add': state.editingId=null; resetDatePicker(); goto('dashboard'); break;
    case 'set-direction': state.formDraft.direction = el.dataset.dir; render(); break;
    case 'suggest-name': state.formDraft.name = el.dataset.name; render(); break;
    case 'open-date-picker':
      (function(){
        var field = el.dataset.field;
        var current = state.formDraft[field];
        var base = current ? new Date(current+'T00:00:00') : new Date();
        state.datePicker = { open:true, field:field, viewYear:base.getFullYear(), viewMonth:base.getMonth() };
        render();
      })();
      break;
    case 'dp-prev-month':
      state.datePicker.viewMonth--;
      if (state.datePicker.viewMonth<0){ state.datePicker.viewMonth=11; state.datePicker.viewYear--; }
      render();
      break;
    case 'dp-next-month':
      state.datePicker.viewMonth++;
      if (state.datePicker.viewMonth>11){ state.datePicker.viewMonth=0; state.datePicker.viewYear++; }
      render();
      break;
    case 'pick-date':
      state.formDraft[state.datePicker.field] = el.dataset.date;
      state.datePicker.open = false;
      render();
      break;
    case 'close-date-picker': state.datePicker.open = false; render(); break;
    case 'save-debt': submitAdd(); break;
    case 'update-debt': submitUpdate(); break;
    case 'set-filter': state.filter = el.dataset.filter; rerenderHistoryListOnly(); updateFilterTabsUI(el); break;
    case 'row-tap': openModal(id); break;
    case 'row-swipe-action':
      var d = findDebt(id);
      if (d && d.status==='active') closeDebtAction(id);
      else if (d) reopenDebtAction(id);
      break;
    case 'close-modal': case 'close-modal-bg': closeModal(); break;
    case 'modal-close-debt': closeDebtAction(id); closeModal(); break;
    case 'modal-reopen-debt': reopenDebtAction(id); closeModal(); break;
    case 'modal-edit-debt': openEditScreen(id); break;
    case 'modal-delete-request': state.modalConfirmDelete = true; render(); break;
    case 'modal-delete-cancel': state.modalConfirmDelete = false; render(); break;
    case 'modal-delete-confirm': deleteDebtAction(id); break;
    case 'toast-undo': undoClose(id); break;
    case 'settings-set-pin':
      state.settingsOpen=false; resetPinEntry(); state.pinMode='setup-1'; state.pinFirstEntry='';
      goto('setup');
      break;
    case 'settings-remove-pin':
      state.settings.pinHash = null; saveSettings(); state.settingsOpen=false; render();
      break;
    case 'bg-pick':
      (function(){ var inp = document.getElementById('bg-file-input'); if (inp) inp.click(); })();
      break;
    case 'bg-remove': removeBgImage(); break;
    case 'request-wipe-settings': state.confirmWipe = true; render(); break;
    case 'cancel-wipe-settings': state.confirmWipe = false; render(); break;
    case 'confirm-wipe-settings':
      (async function(){
        state.debts = []; state.settings = {pinHash:null, onboarded:true};
        await saveDebts(); await saveSettings();
        state.confirmWipe=false; state.settingsOpen=false;
        goto('dashboard');
      })();
      break;
  }
}
function updateFilterTabsUI(clickedEl){
  var parent = clickedEl.parentElement;
  parent.querySelectorAll('button').forEach(function(b){ b.classList.remove('active'); });
  clickedEl.classList.add('active');
}

function onAppInput(e){
  var el = e.target;
  if (el.dataset && el.dataset.act==='sync-field'){
    state.formDraft[el.dataset.field] = el.value;
  } else if (el.id==='f-amount'){
    var digits = el.value.replace(/[^\d]/g,'');
    state.formDraft.amount = digits;
  } else if (el.id==='f-search'){
    state.searchQuery = el.value;
    rerenderHistoryListOnly();
  }
}
document.addEventListener('DOMContentLoaded', function(){
  document.getElementById('app').addEventListener('blur', function(e){
    if (e.target && e.target.id==='f-amount'){
      e.target.value = state.formDraft.amount ? formatSum(state.formDraft.amount) : '';
    }
  }, true);
  document.getElementById('app').addEventListener('change', function(e){
    if (e.target && e.target.id==='bg-file-input'){
      var file = e.target.files && e.target.files[0];
      if (file) handleBgFileSelected(file);
      e.target.value = '';
    }
  }, true);
});

/* ============ Background image (glass wallpaper) ============ */
function resizeImageForBg(file){
  return new Promise(function(resolve, reject){
    var reader = new FileReader();
    reader.onload = function(ev){
      var img = new Image();
      img.onload = function(){
        var maxDim = 1080;
        var scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        var w = Math.max(1, Math.round(img.width*scale));
        var h = Math.max(1, Math.round(img.height*scale));
        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        try{
          resolve(canvas.toDataURL('image/jpeg', 0.72));
        }catch(err){ reject(err); }
      };
      img.onerror = function(){ reject(new Error('image load failed')); };
      img.src = ev.target.result;
    };
    reader.onerror = function(){ reject(new Error('file read failed')); };
    reader.readAsDataURL(file);
  });
}
async function handleBgFileSelected(file){
  if (!file || file.type.indexOf('image/')!==0){ showToast('Iltimos, rasm faylini tanlang'); return; }
  try{
    showToast('Rasm tayyorlanmoqda\u2026');
    var dataUrl = await resizeImageForBg(file);
    if (dataUrl.length > 4200000){
      showToast('Rasm juda katta, boshqasini tanlang');
      return;
    }
    state.settings.bgImage = dataUrl;
    await saveSettings();
    applyBackgroundImage();
    render();
    showToast('Fon rasmi o\u2019rnatildi');
  }catch(e){
    console.error('bg image error', e);
    showToast('Rasmni o\u2019rnatib bo\u2019lmadi');
  }
}
async function removeBgImage(){
  state.settings.bgImage = null;
  await saveSettings();
  applyBackgroundImage();
  render();
  showToast('Fon rasmi o\u2019chirildi');
}
function applyBackgroundImage(){
  var app = document.getElementById('app');
  if (!app) return;
  if (state.settings.bgImage){
    app.style.backgroundImage = 'linear-gradient(rgba(9,11,17,.62),rgba(9,11,17,.8)), url("'+state.settings.bgImage+'")';
    app.style.backgroundSize = 'cover';
    app.style.backgroundPosition = 'center';
    app.style.backgroundRepeat = 'no-repeat';
  } else {
    app.style.backgroundImage = '';
    app.style.backgroundSize = '';
    app.style.backgroundPosition = '';
    app.style.backgroundRepeat = '';
  }
}

/* ============ Init ============ */
async function init(){
  await loadAll();
  applyBackgroundImage();
  if (!state.settings.onboarded){
    // brand new user, never set up before
    state.pinMode = 'setup-1';
    state.pinFirstEntry = '';
    goto('setup');
  } else if (state.settings.pinHash){
    goto('lock');
  } else {
    goto('dashboard');
  }
}

