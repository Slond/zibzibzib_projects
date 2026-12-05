'use strict';
(() => {
const BOOT=JSON.parse(document.getElementById('sport-boot').textContent);let TODAY=BOOT.today;const $=s=>document.querySelector(s),DRAFT_KEY='sport-draft-'+BOOT.user.id;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={overview:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',sport:'<path d="m5 6 13 13M3 8l5-5M16 21l5-5M2 5l3-3M19 22l3-3M8 5l11 11M5 8l11 11"/>',exercise:'<path d="M9 3H4v18h16V3h-5M9 3h6v4H9zM8 12h8M8 16h5"/>',history:'<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2"/>',program:'<path d="M4 4h16v16H4zM9 4v16M4 10h16M4 15h16"/>',work:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V3h8v4M3 12h18M10 12v3h4v-3"/>',food:'<path d="M5 3v7c0 3 5 3 5 0V3M7.5 3v18M19 21V3c-4 3-4 10 0 10"/>',arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',play:'<path d="m9 5 10 7-10 7z"/>',check:'<path d="m5 12 4 4L19 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',back:'<path d="M19 12H5m5-5-5 5 5 5"/>'};
const icon=k=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${icons[k]||icons.sport}</svg>`;
const EX=[
{id:'press',name:'Жим ногами · широкая постановка',en:'Wide Stance 45 Degree Leg Press',muscle:'Ноги',equipment:'Тренажёр',slug:'wide-stance-45-degree-leg-press.html',youtube:'V3iccY5syPs',sets:3,reps:'10–12',rest:90,weight:80,last:'80 × 12',tips:['Проверь настройку сиденья и страховочных упоров.','Удерживай таз и спину на опоре, двигай платформу плавно.','Завершай разгибание без резкого выпрямления коленей.'],aliases:'leg press жим ног квадрицепс'},
{id:'front',name:'Фронтальный присед',en:'Front Squat',muscle:'Ноги',equipment:'Штанга',slug:'front-squat.html',youtube:'9xAkoz95IFE',sets:3,reps:'8–10',rest:120,weight:40,last:'40 × 10',tips:['Настрой стойку и высоту ограничителей.','Удерживай гриф спереди, сохраняя устойчивый корпус.','Контролируй опускание и подъём.'],aliases:'front squat присед квадрицепс'},
{id:'rdl',name:'Румынская тяга со штангой',en:'Romanian Deadlift',muscle:'Задняя поверхность бедра',equipment:'Штанга',slug:'romanian-deadlift',youtube:'-m45n1_x32E',sets:3,reps:'10–12',rest:90,weight:40,last:'40 × 12',tips:['Начни из устойчивого положения стоя.','Отводи таз назад, ведя гриф близко к ногам.','Возвращайся плавно, контролируя положение корпуса.'],aliases:'romanian deadlift rdl румынская тяга бицепс бедра'},
{id:'curl',name:'Сгибание ног лёжа',en:'Lying Leg Curl',muscle:'Задняя поверхность бедра',equipment:'Тренажёр',slug:'leg-curl.html',vimeo:'877881471',sets:3,reps:'12–15',rest:60,weight:25,last:'25 × 15',tips:['Отрегулируй валик под длину ног.','Сгибай ноги с контролем, не отрывая корпус.','Плавно возвращай валик в исходное положение.'],aliases:'lying leg curl сгибание ног бицепс бедра'},
{id:'calf',name:'Подъём на носки со штангой',en:'Standing Barbell Calf Raise',muscle:'Икры',equipment:'Штанга',slug:'standing-calf-raise.html',vimeo:'756793820',sets:3,reps:'15–20',rest:60,weight:20,last:'20 × 18',tips:['Подготовь устойчивое положение и стойку.','Поднимай пятки плавно, сохраняя равновесие.','Опускайся без отскока.'],aliases:'standing barbell calf raise икры носки'},
{id:'squat',name:'Присед без веса · руки за головой',en:'Prisoner Squat',muscle:'Ноги',equipment:'Без инвентаря',slug:'bodyweight-squat.html',youtube:'0PboqagHAjs',sets:3,reps:'12–15',rest:60,weight:0,last:'Без веса × 15',tips:['Встань устойчиво, расположи руки за головой.','Присядь с контролем, сохраняя опору на стопы.','Плавно вернись в положение стоя.'],aliases:'bodyweight squat prisoner squat присед без веса домашняя'},
{id:'bridge',name:'Ягодичный мост без веса',en:'Bodyweight Glute Bridge',muscle:'Ягодицы',equipment:'Без инвентаря',slug:'bodyweight-glute-bridge',youtube:'mm4wbmtDrUc',sets:3,reps:'12–15',rest:60,weight:0,last:'Без веса × 15',tips:['Ляг на спину, поставь стопы на пол.','Подними таз усилием ягодиц, без переразгибания поясницы.','Опусти таз плавно.'],aliases:'bodyweight glute bridge ягодичный мост домашняя'},
{id:'bench',name:'Жим гантелей лёжа',en:'Dumbbell Bench Press',muscle:'Грудь',equipment:'Гантели и скамья',slug:'dumbbell-bench-press.html',youtube:'dGqI0Z5ul4k',sets:3,reps:'8–12',rest:90,weight:16,last:'16 × 12',tips:['Подготовь гантели и устойчивую скамью.','Опускай гантели плавно по удобной траектории.','Выжимай вверх, сохраняя контроль.'],aliases:'dumbbell bench press жим грудь'},
{id:'row',name:'Тяга гантелей в наклоне',en:'Bent Over Dumbbell Row',muscle:'Спина',equipment:'Гантели',slug:'bent-over-dumbbell-row.html',youtube:'DhewkuU_95s',sets:3,reps:'10–12',rest:90,weight:14,last:'14 × 12',tips:['Займи устойчивое положение с наклоном корпуса.','Подтяни гантели, сохраняя положение спины.','Опусти гантели под контролем.'],aliases:'bent over dumbbell row тяга спина'}
];
function mediaFor(url){try{const u=new URL(url),host=u.hostname;if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return {};let youtube;if(['www.youtube.com','youtube.com','www.youtube-nocookie.com'].includes(host))youtube=u.searchParams.get('v')||u.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1];if(host==='youtu.be')youtube=u.pathname.slice(1);if(youtube&&/^[a-zA-Z0-9_-]{11}$/.test(youtube))return {youtube};if(['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(host)){const match=u.pathname.match(/^\/(?:video\/)?(\d+)(?:\/([a-zA-Z0-9]+))?\/?$/);if(match){const hash=u.searchParams.get('h')||match[2]||'';if(!hash||/^[a-zA-Z0-9]+$/.test(hash))return {vimeo:match[1],vimeoHash:hash};}}}catch{}return {};}
function videoEmbed(e){const url=e.youtube?new URL('https://www.youtube.com/embed/'+e.youtube):new URL('https://player.vimeo.com/video/'+e.vimeo);if(e.vimeoHash)url.searchParams.set('h',e.vimeoHash);url.searchParams.set('autoplay','1');if(e.youtube)url.searchParams.set('rel','0');return url.href;}
function videoWatch(e){if(e.youtube)return 'https://www.youtube.com/watch?v='+e.youtube;if(e.vimeo)return 'https://vimeo.com/'+e.vimeo+(e.vimeoHash?'/'+e.vimeoHash:'');return e.videoUrl||'';}
function ownExercise(id,e){return {...e,id,...mediaFor(e.videoUrl),sets:3,reps:'10–12',rest:90,weight:e.bodyweight?0:1,tips:(e.instructions||'').split('\n').filter(Boolean),aliases:e.en};}
const BASE_EXERCISES=new Map(EX.map(e=>[e.id,e]));
for(const [id,definition] of Object.entries(BOOT.catalog||{})){const item=ownExercise(id,definition),legacy=BASE_EXERCISES.get(id);if(legacy){if(!item.youtube&&!item.vimeo)Object.assign(item,mediaFor(legacy.youtube?'https://youtu.be/'+legacy.youtube:'https://vimeo.com/'+legacy.vimeo));for(const key of ['sets','reps','rest','weight','aliases'])if(legacy[key]!=null)item[key]=legacy[key];}BASE_EXERCISES.set(id,item);}
const nameOrder=new Intl.Collator('ru',{sensitivity:'base'});
let state;
function catalog(){return [...BASE_EXERCISES.keys(),...Object.keys(state.exercises)].map(exercise).sort((a,b)=>nameOrder.compare(a.name,b.name));}
function exerciseDefinition(id){return BOOT.catalog?.[id]?{...BOOT.catalog[id],...state?.exerciseOverrides?.[id]}:state?.exercises[id];}
function exercise(id){const base=BASE_EXERCISES.get(id),definition=exerciseDefinition(id);if(!definition)return base;const item=ownExercise(id,definition);if(base)for(const key of ['sets','reps','rest'])item[key]=base[key];return item;}
const source=e=>e.sourceUrl||(e.slug?'https://www.muscleandstrength.com/exercises/'+e.slug:e.videoUrl||'');
function sourceOnlyVideo(e){return !!e.vimeo&&/^https:\/\/(?:www\.)?muscleandstrength\.com\/exercises\//.test(e.sourceUrl||'')&&(!BOOT.catalog?.[e.id]||BOOT.catalog[e.id].videoUrl===e.videoUrl);}

const clone=o=>JSON.parse(JSON.stringify(o));
const date=d=>new Date(d+'T12:00:00+05:00'), fmt=(d,options={day:'numeric',month:'long'})=>date(d).toLocaleDateString('ru-RU',{...options,timeZone:'Asia/Almaty'});
const iso=d=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const addDays=(d,n)=>{const v=date(d);v.setUTCDate(v.getUTCDate()+n);return iso(v)};
const dayOf=d=>date(d).getUTCDay();
function defaultPrescription(id){const e=exercise(id);return {id,sets:e.sets,reps:e.reps,rest:e.rest,note:''};}
function templateFor(id){return state.templates[id];}
function planFor(session){return session.plan||templateFor(session.template);}
function prescription(session,id){return planFor(session).exercises.find(e=>e.id===id)||defaultPrescription(id);}
const idsFor=session=>planFor(session).exercises.map(e=>e.id);
function newWorkoutId(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');}
function newSession(template,manual=false){const plan=clone(templateFor(template));return {workoutId:newWorkoutId(),template,originalTemplate:template,plan,originalPlan:clone(plan),status:'planned',sets:{},revisions:[],note:'',feel:'good',manual};}
const blankSet=()=>({weight:'',reps:'',done:false});
const {toKg,fromKg,resizeSets,previousExerciseSets}=SportWorkout;
const kgLabel=value=>Number(value)===0?'Без веса':Number(value).toLocaleString('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1})+' кг';
const inputUnit=(s,id)=>s.weightUnits?.[id]||'kg';
const weightEntry=(value,unit)=>fromKg(value,unit).replace('.',',');
state=clone(BOOT.state);state.undo??=null;
let revision=BOOT.revision,pendingSave=null,saving=false,saveError=null,savePromise=Promise.resolve();
const reviewedWorkouts=new Set(BOOT.reviewedWorkouts||[]);
const standalone=true; let page='overview'; const params=new URLSearchParams(location.search);let selected=/^\d{4}-\d{2}-\d{2}$/.test(params.get('date')||'')&&!isNaN(date(params.get('date')))?params.get('date'):TODAY;let month=selected.slice(0,7);let query='',libraryPage=0;const LIBRARY_PAGE_SIZE=36;let calendarView='month',editorDraft=null,editorPalette=false,editorQuery='';let exerciseDraft=null;let toastTimeout;let timerEnd=0,timerRemaining=90;
const catalogFilters={muscle:new Set(),equipment:new Set()};
const muscleGroups={
 'Спина':['Верх спины','Широчайшие','Трапеции','Поясница'],
 'Руки':['Бицепс','Трицепс','Предплечья','Ладонная фасция'],
 'Живот':['Пресс','Косые мышцы живота'],
 'Ноги':['Квадрицепсы','Задняя поверхность бедра','Икры','Ягодицы','Сгибатели бедра',
  'Приводящие мышцы бедра','Отводящие мышцы бедра','Подвздошно-большеберцовый тракт','Подошвенная фасция'],
};
const WORKOUT_EXERCISE_LIMIT=50;
function documentState(){return clone(state);}
function rememberDraft(){try{localStorage.setItem(DRAFT_KEY,JSON.stringify({revision,state:documentState()}));}catch{}}
function forgetDraft(){try{localStorage.removeItem(DRAFT_KEY);}catch{}}
function readDraft(){try{const d=JSON.parse(localStorage.getItem(DRAFT_KEY));return d&&Number.isInteger(d.revision)&&d.state?.version===1&&d.state.sessions&&Array.isArray(d.state.events)&&d.state.preferences?d:null;}catch{return null;}}
async function api(payload){
 const cookie=document.cookie.split('; ').find(v=>v.startsWith('csrf_token='));
 let response;try{response=await fetch('/sport/api/state',{method:'PUT',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-CSRF-Token':cookie?decodeURIComponent(cookie.slice(11)):''},body:JSON.stringify(payload)});}catch{throw new Error('Нет связи с сервером. Изменения сохранены в черновике этого браузера.');}
 let data;try{data=await response.json();}catch{data={detail:'Неожиданный ответ сервера. Скачай черновик и обнови страницу.'};}
 if(!response.ok){const error=new Error(typeof data.detail==='string'?data.detail:'Не удалось сохранить журнал.');error.status=response.status;throw error;}return data;
}
async function recoverDraft(){
 const draft=readDraft();
 if(!draft||draft.revision!==revision||saving)return;
 const buttons=[...modal.querySelectorAll('button')];
 for(const button of buttons)button.disabled=true;
 saving=true;
 try{
  await api(draft);
 }catch(error){
  const notice=$('#draft-recovery-error');
  if(notice)notice.textContent=error.message;
  for(const button of buttons)button.disabled=false;
  return;
 }finally{
  saving=false;
 }
 forgetDraft();
 location.reload();
}
function save(){pendingSave=documentState();rememberDraft();if(!saving&&!saveError)savePromise=drainSaves();updateStorage();}
async function drainSaves(){saving=true;updateStorage();try{while(pendingSave){const doc=pendingSave;pendingSave=null;const result=await api({revision,state:doc});revision=result.revision;if(pendingSave)rememberDraft();else forgetDraft();}}catch(error){saveError=error;pendingSave=documentState();rememberDraft();toast(error.message);}finally{saving=false;updateStorage();}}
function updateStorage(){const el=$('#save-status');if(el)el.textContent=saveError?'Есть несохранённые изменения':saving||pendingSave?'Сохраняю…':'Сохранено на сервере';const warn=$('#storage-warning');if(warn){warn.hidden=!saveError;warn.innerHTML=saveError?`<span>${esc(saveError.message)}</span><button class="btn secondary small" data-action="export">Скачать черновик</button>${saveError.status===409?'<button class="btn secondary small" data-action="reload-state">Обновить страницу</button>':'<button class="btn secondary small" data-action="retry-save">Повторить сохранение</button>'}`:'';}}
function toast(msg,undo=false){clearTimeout(toastTimeout);$('#toast').innerHTML=esc(msg)+(undo?'<button data-action="undo">Отменить</button>':'');$('#toast').classList.add('show');toastTimeout=setTimeout(()=>$('#toast').classList.remove('show'),6500);}
function mutate(label,fn,day=selected){const old=clone({...state,undo:null});fn();state.events.unshift({label,day,at:new Date().toISOString(),id:Date.now()});state.events=state.events.slice(0,2000);state.undo={snapshot:old,label};save();render();toast(label,true);}
function undo(){if(editorDraft){toast('Сначала сохрани или закрой редактор тренировки.');return;}if(!state.undo)return;state=state.undo.snapshot;save();render();toast('Последнее действие отменено');}
function current(d=selected){return state.sessions[d];}
function count(s){return s?idsFor(s).reduce((n,id)=>n+(s.sets[id]||[]).filter(x=>x.done).length,0):0;}
function total(s){return s?planFor(s).exercises.reduce((n,e)=>n+e.sets,0):0;}
function badge(s){if(!s)return '<span class="badge">Отдых</span>';const map={planned:['orange','По плану'],started:['blue','В процессе'],done:['green','Выполнено'],partial:['blue','Частично'],skipped:['red','Пропуск'],moved:['','Перенесено']};const [c,t]=map[s.status]||map.planned;return `<span class="badge ${c}">${t}</span>`;}
function link(p,d){return '/sport#'+(p==='index'?'overview':p)+(d?'?date='+d:'');}
function heading(title,subtitle,buttons=''){return `<div class="page-head"><div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div><div class="inline">${buttons}</div></div>`;}
function figure(session){return SportMuscles.render(session,exercise);}
function feedbackLink(session,style='subtle-link'){
 if(!['done','partial'].includes(session.status)||!reviewedWorkouts.has(session.workoutId))return '';
 return `<a class="${style}" href="/sport/coaching/feedback/${esc(session.workoutId)}">Отзывы тренера</a>`;
}
function boot(){const nav=[['overview','Обзор','index'],['calendar','Календарь','calendar'],['exercise','Упражнения','exercises'],['program','Моя программа','program'],['history','История','history']];$('#navigation').innerHTML=nav.map(([i,label,file])=>`<a href="/sport#${i==='exercise'?'exercises':i}" class="${page===(i==='exercise'?'exercises':i)||page==='workout'&&i==='overview'?'active':''}" ${page===(i==='exercise'?'exercises':i)?'aria-current="page"':''}>${icon(i)}${label}</a>`).join('')+"<a href=\"/sport/coaching\">Мой тренер</a><a href=\"/sport/coaching/students\">Ученики</a>";$('#navigation').hidden=page==='nutrition';$('.section-heading').textContent=page==='nutrition'?'Питание':'Спорт';$('#crumb-page').textContent=page==='nutrition'?'Питание':'Спорт';updateStorage();render();}
function render(){const views={overview:overview,calendar:calendar,workout:workout,exercises:library,program:program,history:history,nutrition:nutrition};$('#main').innerHTML=(views[page]||overview)();if(page==='exercises')filterLibrary();updateStorage();updateTimer();}
function weekStart(d=TODAY){return addDays(d,-((dayOf(d)+6)%7));}
function weekMetrics(){const entries=Object.entries(state.sessions).filter(([d,s])=>d>=weekStart()&&d<=addDays(weekStart(),6)&&s.status!=='moved');return {done:entries.filter(([,s])=>s.status==='done').length,planned:entries.length,minutes:entries.reduce((n,[,s])=>n+(['done','partial'].includes(s.status)?s.duration||0:0),0),sets:entries.reduce((n,[,s])=>n+count(s),0)};}
function agendaItem(d,s){return `<div class="agenda"><div class="agenda-date">${fmt(d,{weekday:'short'})}<br>${fmt(d,{day:'numeric',month:'short'})}</div><div class="agenda-info"><a class="row-link" href="${link('workout',d)}">${esc(planFor(s).title)}</a><p>${esc(planFor(s).place)} · ${s.duration||planFor(s).minutes} мин${s.reason?' · '+esc(s.reason):''}</p></div>${badge(s)}</div>`;}
function heroWorkout(day,session,{upcoming=false}={}){
 const active=session&&session.status!=='moved',plan=active?planFor(session):null;
 const label=upcoming?(day===addDays(TODAY,1)?'Завтра':fmt(day,{weekday:'long',day:'numeric',month:'long'})):'Сегодня';
 return `<section class="hero${upcoming?' hero-upcoming':''}" aria-label="${upcoming?'Следующая тренировка':'Сегодня'}"><div class="hero-content"><div class="between"><span class="eyebrow">${upcoming?'Следующая тренировка<br>':''}${esc(label)} · ${esc(state.preferences.time)}</span>${badge(session)}</div><h2>${esc(plan?.title||'День восстановления')}</h2>${plan?.desc||!active?`<p>${plan?esc(plan.desc):'Восстановление — часть плана. Можно оставить день свободным или добавить свою тренировку.'}</p>`:''}<div class="meta"><span>${plan?esc(plan.place):'Свободный день'}</span><span>${plan?idsFor(session).length+' упражнений':'Без нагрузки по плану'}</span>${plan?`<span>~${plan.minutes} мин</span>`:''}</div><div class="inline">${plan?`<a class="btn" href="${link('workout',day)}">${upcoming?'Посмотреть тренировку':['done','partial'].includes(session.status)?'Посмотреть результат':session.status==='started'?'Продолжить тренировку':'Открыть тренировку'}${icon('arrow')}</a>`:'<button class="btn" data-action="add">Запланировать тренировку</button>'}${plan&&!upcoming&&!['done','partial'].includes(session.status)?`<button class="btn secondary" data-action="change" data-date="${day}">Изменить</button>`:''}</div></div>${figure(session)}</section>`;
}
function dashboardWorkouts(focus){
 if(focus.mode==='today')return heroWorkout(...focus.current);
 if(focus.mode==='upcoming')return heroWorkout(...focus.next,{upcoming:true});
 if(focus.mode==='rest')return heroWorkout(TODAY,null);
 const [day,session]=focus.completed,plan=planFor(session);
 return `<div class="workout-focus"><div class="workout-focus-grid"><section class="workout-result panel" aria-label="Последняя завершённая тренировка"><span class="eyebrow">${day===TODAY?'Сегодня':fmt(day,{day:'numeric',month:'long'})}</span>${badge(session)}<h2>${esc(plan.title)}</h2><p class="tiny muted">${esc(plan.place)}</p><div class="workout-result-metrics"><span>${count(session)} из ${total(session)} подходов</span>${session.duration?`<span>${session.duration} мин</span>`:''}</div><a class="subtle-link" href="${link('workout',day)}">Посмотреть результат →</a></section>${focus.next?heroWorkout(...focus.next,{upcoming:true}):`<section class="hero hero-no-upcoming" aria-label="Следующая тренировка"><div class="hero-content"><span class="eyebrow">Следующая тренировка</span><h2>Пока не запланирована</h2><p>Выбери дни и тренировки в расписании календаря.</p><a class="btn secondary" href="/sport#calendar?view=schedule">Настроить расписание ${icon('arrow')}</a></div></section>`}</div></div>`;
}
function overview(){const focus=SportWorkout.dashboardFocus(state.sessions,TODAY),m=weekMetrics(),s=current(TODAY),active=s&&s.status!=='moved';const week=Array.from({length:7},(_,i)=>addDays(weekStart(),i));const recent=Object.entries(state.sessions).filter(([d,s])=>d<TODAY&&['done','partial'].includes(s.status)).sort(([a],[b])=>b.localeCompare(a)).slice(0,2);const bars=Array.from({length:4},(_,i)=>{const start=addDays(weekStart(),(i-3)*7),end=addDays(start,6);return Object.entries(state.sessions).filter(([d,s])=>d>=start&&d<=end&&['done','partial'].includes(s.status)).reduce((n,[,s])=>n+(s.duration||0),0)});const max=Math.max(...bars,1);
return heading('Спорт',fmt(TODAY,{weekday:'long',day:'numeric',month:'long'}),`<button class="btn secondary" data-action="add">${icon('calendar')}Запланировать</button>`)+`<div class="stats"><div class="stat"><div class="stat-label">Тренировки за неделю</div><div class="stat-value">${m.done}<small> / ${m.planned}</small></div><div class="tiny">Завершённые / запланированные</div></div><div class="stat"><div class="stat-label">Время в движении</div><div class="stat-value">${m.minutes}<small> мин</small></div><div class="tiny">За текущую неделю</div></div><div class="stat"><div class="stat-label">Рабочие подходы</div><div class="stat-value">${m.sets}</div><div class="tiny">Фактически отмеченные</div></div><div class="stat"><div class="stat-label">Следующий шаг</div>${focus.next&&focus.mode!=='today'?`<a class="stat-value stat-action" href="${link('workout',focus.next[0])}">Посмотреть тренировку</a><div class="tiny">${fmt(focus.next[0])}</div>`:active?`<a class="stat-value stat-action" href="${link('workout',TODAY)}">${['done','partial'].includes(s.status)?'Посмотреть результат':s.status==='started'?'Продолжить тренировку':'Открыть тренировку'}</a><div class="tiny">Сегодня</div>`:'<button class="stat-value stat-action" data-action="add">Запланировать занятие</button>'}</div></div><div class="dashboard"><div>${dashboardWorkouts(focus)}<section class="panel"><div class="panel-head"><h2>Эта неделя</h2><a class="subtle-link" href="/sport#calendar">Весь календарь →</a></div><div class="week">${week.map(d=>{const s=current(d);return `<a class="week-day ${d===TODAY?'today':''}" href="${link('calendar',d)}"><span>${fmt(d,{weekday:'short'})}</span><b>${fmt(d,{day:'numeric'})}</b><i class="day-dot ${s?.status||''}"></i></a>`}).join('')}</div><div class="week-caption">${fmt(weekStart())} — ${fmt(addDays(weekStart(),6))} · Алматы, UTC+5</div>${week.filter(d=>current(d)).map(d=>agendaItem(d,current(d))).join('')}</section><section class="panel section-space"><div class="panel-head"><h2>Последние тренировки</h2><a href="/sport#history" class="subtle-link">История →</a></div>${recent.map(([d,s])=>agendaItem(d,s)).join('')||'<div class="empty">Здесь появятся завершённые тренировки.</div>'}</section></div><aside class="stack"><section class="panel"><div class="panel-body"><div class="program-stripe"></div><span class="eyebrow">Моя программа</span><div class="program-name">Мои тренировки</div><p class="small muted">${state.preferences.days.length} дн. в неделю · ${Object.keys(state.templates).length} тренировок</p><div class="progress"><i style="width:${m.done/m.planned*100||0}%"></i></div><div class="between tiny muted"><span>На этой неделе</span><span>${m.done} из ${m.planned}</span></div><a href="/sport#program" class="btn secondary section-space" style="width:100%">Посмотреть программу</a></div></section><section class="panel"><div class="panel-head"><h2>Твой ритм</h2><span class="tiny muted">мин / неделю</span></div><div class="panel-body"><div class="mini-chart" role="img" aria-label="Записанные минуты по неделям: ${bars.join(', ')}"><div class="hide">Записанные минуты</div>${bars.map((v,i)=>`<div class="chart-col"><span>${v}</span><i style="height:${Math.max(v/max*65,3)}px"></i><span>${fmt(addDays(weekStart(),(i-3)*7),{day:'numeric',month:'short'})}</span></div>`).join('')}</div><p class="tiny muted">${fmt(addDays(weekStart(),-21))} — ${fmt(addDays(weekStart(),6))}. Фактические минуты, текущая неделя ещё идёт.</p></div></section><section class="panel"><div class="panel-body"><div class="suggestion"><h3>Планы меняются — это нормально</h3><p>Замени зал на дом или перенеси занятие. Исходный план останется в истории.</p></div><div class="suggestion"><h3>Техника рядом</h3><p>В каждом упражнении есть видео, источник и короткая памятка.</p><a href="/sport#exercises" class="subtle-link" style="display:block;margin-top:12px">Открыть упражнения →</a></div></div></section></aside></div><p class="notice">История начинается с твоих записей. Тренировки можно добавить вручную или назначить на вкладке «Расписание» в календаре.</p>`;}
function monthCalendar(){const first=month+'-01',offset=(dayOf(first)+6)%7,start=addDays(first,-offset),days=new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate(),cells=Math.ceil((offset+days)/7)*7,s=current();return `<div class="calendar-layout"><section class="panel"><div class="panel-head"><h2 style="text-transform:capitalize">${fmt(first,{month:'long',year:'numeric'})}</h2><div class="inline"><button class="icon-btn" aria-label="Предыдущий месяц" data-action="month-prev">‹</button><button class="btn ghost small" data-action="today">Сегодня</button><button class="icon-btn" aria-label="Следующий месяц" data-action="month-next">›</button></div></div><div class="calendar-weekheads">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(x=>'<span>'+x+'</span>').join('')}</div><div class="calendar-grid">${Array.from({length:cells},(_,i)=>{const d=addDays(start,i),s=current(d);return `<button class="calendar-cell ${d.slice(0,7)!==month?'off':''} ${d===selected?'selected':''} ${d===TODAY?'today':''}" data-action="day" data-date="${d}" aria-label="${fmt(d)}: ${s?esc(planFor(s).title)+', '+s.status:'отдых'}" aria-pressed="${d===selected}"><span class="day-number">${Number(d.slice(-2))}</span>${s?`<span class="calendar-event ${s.status}">${s.status==='done'?'✓ ':s.status==='skipped'?'× ':s.status==='moved'?'→ ':''}${esc(planFor(s).title)}</span>`:''}</button>`}).join('')}</div><div class="panel-body"><div class="legend"><span><i></i>Выполнено</span><span><i class="planned"></i>По плану</span><span><i class="skipped"></i>Пропуск</span><span><i class="rest"></i>Отдых / перенос</span></div></div></section><aside class="stack"><section class="panel"><div class="panel-body day-detail"><div class="between"><span class="eyebrow">${selected===TODAY?'Сегодня':fmt(selected,{weekday:'long'})}</span>${badge(s)}</div><h2>${fmt(selected)}</h2><h3 style="margin:15px 0 7px">${s?planFor(s).title:'Восстановление'}</h3><p>${s?`${esc(planFor(s).place)} · ${idsFor(s).length} упражнений · ~${planFor(s).minutes} мин`:'На этот день тренировки нет. Оставь его для отдыха или добавь занятие.'}${s?.reason?'<br>Причина: '+esc(s.reason):''}${s?.movedTo?'<br>Перенесено на '+fmt(s.movedTo):''}</p>${s&&s.status!=='moved'?`<a class="btn" href="${link('workout',selected)}">${['done','partial'].includes(s.status)?'Результат':'Открыть тренировку'}${icon('arrow')}</a>${!['done','partial'].includes(s.status)?`<button class="btn secondary" data-action="change">Изменить тренировку</button>${selected<=TODAY?`<button class="btn ghost" data-action="skip">${count(s)?'Остановить тренировку':'Тренировки не было'}</button>`:''}`:''}`:`${s?.movedTo?`<a class="btn" href="${link('workout',s.movedTo)}">Открыть перенесённую →</a>`:'<button class="btn" data-action="add">+ Запланировать</button>'}`}</div></section></aside></div>`;}
function getSets(s,id){if(!s.sets[id])s.sets[id]=Array.from({length:prescription(s,id).sets},blankSet);return s.sets[id];}
function workout(){const s=current();if(!s||s.status==='moved')return heading(fmt(selected),s?.movedTo?'Тренировка перенесена на '+fmt(s.movedTo):'На сегодня занятия не запланированы')+`<div class="panel"><div class="panel-body"><h2>${s?.movedTo?'Тренировка перенесена':'День восстановления'}</h2><p class="muted small" style="margin:12px 0 20px">${s?.movedTo?'Исходная запись сохранена. Занятие доступно по новой дате.':'Здесь можно добавить тренировку или оставить день свободным.'}</p>${s?.movedTo?`<a class="btn" href="${link('workout',s.movedTo)}">Открыть перенесённую →</a>`:'<button class="btn" data-action="add">Запланировать тренировку</button>'}</div></div>`;const closed=['done','partial','skipped'].includes(s.status),future=selected>TODAY,locked=closed||future;
return heading(planFor(s).title,`${fmt(selected,{day:'numeric',month:'long',weekday:'long'})} · ${planFor(s).place}`,`<a href="${link('calendar',selected)}" class="btn secondary">${icon('calendar')}Календарь</a>${feedbackLink(s,'btn secondary')}${!['done','partial'].includes(s.status)?'<button class="btn secondary" data-action="change">Изменить</button>':''}`)+`${s.status==='skipped'?`<div class="warning">Тренировки не было: ${esc(s.reason)}. <button class="subtle-link" data-action="restore">Вернуть в план</button></div>`:''}${future?'<div class="warning">Будущая тренировка. План можно менять, подходы отмечаются в день занятия или позже.</div>':''}<div class="session-summary">${badge(s)}<div><small>Упражнения</small><b>${idsFor(s).length}</b></div><div><small>Подходы</small><b id="session-count">${count(s)} / ${total(s)}</b></div><div><small>${closed?'Записано':'По плану'}</small><b>${s.duration||planFor(s).minutes} мин</b></div><div><small>Вариант</small><b>${s.template===s.originalTemplate&&(JSON.stringify(s.plan)===JSON.stringify(s.originalPlan)||JSON.stringify(s.plan)===JSON.stringify(state.templates[s.template]))?'По программе':'Изменён для занятия'}</b></div></div><div class="workout-layout"><div><div class="note" style="margin-bottom:20px">Поля «Вес» и «Повторы» — фактический результат; отмечай только выполненные подходы. Вес гантелей указан для одной гантели.</div>${idsFor(s).map((id,i)=>workoutExercise(s,id,i,locked)).join('')}${workoutTemplateForAddition(s)?'<button class="btn secondary workout-exercise-add" data-action="workout-picker">+ Добавить упражнение</button>':''}<p class="tiny muted">Без дополнительного веса — 0. В истории и колонке «Прошлый раз» вес всегда указан в кг.</p><div class="workout-footer">${!locked?`<button class="btn ghost" data-action="skip">${count(s)?'Остановить':'Тренировки не было'}</button><button class="btn" id="finish-button" data-action="finish" ${!count(s)?'disabled':''}>${icon('check')}Завершить тренировку</button>`:closed?'<button class="btn secondary" data-action="reopen">Исправить запись</button>':''}</div></div><aside class="stack sticky"><section class="panel"><div class="panel-body"><div class="eyebrow">Отдых между подходами</div><div class="timer-number" id="timer-number">01:30</div><div class="timer-label" id="timer-label">Запускается после отметки подхода</div><div class="timer-settings">${[60,90,120].map(t=>`<button class="btn secondary small" data-action="timer-set" data-seconds="${t}">${t} с</button>`).join('')}</div><div class="inline"><button class="btn secondary small" data-action="timer-toggle" id="timer-toggle">Старт</button><button class="btn ghost small" data-action="timer-reset">Сбросить</button></div></div></section><section class="panel"><div class="panel-body"><h3>Как самочувствие?</h3><label class="section-space">Перед тренировкой<select id="feel" ${locked?'disabled':''}><option value="good" ${s.feel==='good'?'selected':''}>Всё хорошо</option><option value="tired" ${s.feel==='tired'?'selected':''}>Усталость</option><option value="low" ${s.feel==='low'?'selected':''}>Мало энергии</option></select></label><label class="section-space">Заметка к занятию<textarea id="session-note" rows="4" maxlength="1500" placeholder="Как прошла тренировка, что изменить…" ${locked?'disabled':''}>${esc(s.note)}</textarea></label><p class="notice">Усталость можно записать без автоматической оценки готовности.</p></div></section><div class="note">Тренажёр занят? Замени одно упражнение. Подходы с результатами сохраняются, для замены нужна ещё не начатая часть.</div></aside></div>`;}
function workoutExercise(s,id,index,locked){
 const e=exercise(id),config=prescription(s,id),sets=getSets(s,id),unit=locked?'kg':inputUnit(s,id);
 const previousSets=previousExerciseSets(state.sessions,selected,id);
 return `<section class="exercise-block" data-exercise="${id}">
  <div class="exercise-top"><span class="exercise-num">${String(index+1).padStart(2,'0')}</span><div class="exercise-title"><button data-action="technique" data-id="${id}">${esc(e.name)}</button><p>${config.sets} × ${esc(config.reps)} · отдых ${config.rest} сек</p>${config.note?`<p>${esc(config.note)}</p>`:''}</div><button class="btn secondary small" data-action="technique" data-id="${id}">${icon('play')}Как делать</button>${!locked?`<button class="icon-btn" data-action="replace-exercise" data-id="${id}" aria-label="Заменить: ${esc(e.name)}">⇄</button>`:''}</div>
  <div class="set-grid header"><span>Подход</span><div class="weight-heading"><span>Вес${locked?', кг':''}</span>${!locked?`<div class="weight-unit-toggle" data-unit="${unit}" role="group" aria-label="Единицы веса: ${esc(e.name)}">${['kg','lbs'].map(value=>`<button type="button" data-action="weight-unit" data-id="${id}" data-unit="${value}" aria-pressed="${unit===value}">${value}</button>`).join('')}</div>`:''}</div><span>Повторы</span><span>Прошлый раз, кг</span><span>Готово</span></div>
  ${sets.map((set,n)=>`<div class="set-grid ${set.done?'complete':''}"><span class="set-number">${n+1}</span><input type="text" inputmode="decimal" maxlength="16" autocomplete="off" spellcheck="false" aria-label="Вес, ${esc(e.name)}, подход ${n+1}" aria-description="${unit==='lbs'?'Вес в фунтах':'Вес в килограммах'}" placeholder="${e.weight===0?'0':unit}" value="${esc(weightEntry(set.weight,unit))}" data-field="weight" data-id="${id}" data-index="${n}" ${locked?'disabled':''}><input type="number" min="1" max="500" step="1" inputmode="numeric" aria-label="Повторы, ${esc(e.name)}, подход ${n+1}" placeholder="${esc(config.reps)}" value="${esc(set.reps)}" data-field="reps" data-id="${id}" data-index="${n}" ${locked?'disabled':''}><span class="last">${esc(lastResult(previousSets[n]))}</span><label class="check"><input type="checkbox" aria-label="Готово, ${esc(e.name)}, подход ${n+1}" data-field="done" data-id="${id}" data-index="${n}" ${set.done?'checked':''} ${locked?'disabled':''}></label></div>`).join('')}
  ${!locked?`<div class="set-controls"><button type="button" class="btn secondary small" data-action="remove-set" data-id="${id}" aria-label="Убрать подход: ${esc(e.name)}" ${sets.length<=1?'disabled':''}>− Подход</button><span class="tiny muted">${sets.length} ${sets.length===1?'подход':sets.length<5?'подхода':'подходов'}</span><button type="button" class="btn secondary small" data-action="add-set" data-id="${id}" aria-label="Добавить подход: ${esc(e.name)}" ${sets.length>=12?'disabled':''}>+ Подход</button></div>`:''}
 </section>`;
}
function workoutInputsValid(){
 for(const el of document.querySelectorAll('[data-field="weight"],[data-field="reps"]'))if(!el.checkValidity()){el.reportValidity();return false;}
 return true;
}
function editSetField(el){
 const s=current();if(!s||selected>TODAY||!['planned','started'].includes(s.status))return;
 const set=getSets(s,el.dataset.id)[Number(el.dataset.index)],wasDone=set.done,row=el.closest('.set-grid');
 if(wasDone){set.done=false;row.querySelector('input[type=checkbox]').checked=false;row.classList.remove('complete');}
 el.setCustomValidity('');let valid=el.checkValidity();
 if(valid){try{if(el.dataset.field==='reps'&&el.value!==''&&!/^\d+$/.test(el.value))throw Error();set[el.dataset.field]=el.dataset.field==='weight'?toKg(el.value,inputUnit(s,el.dataset.id)):el.value;}catch{valid=false;el.setCustomValidity(el.dataset.field==='weight'?'Укажи корректный вес: не больше 2000 kg или эквивалента в lbs.':'Укажи целое число повторов от 1 до 500.');}}
 if(valid)el.removeAttribute('aria-invalid');else el.setAttribute('aria-invalid','true');
 if($('#session-count'))$('#session-count').textContent=count(s)+' / '+total(s);
 if($('#finish-button'))$('#finish-button').disabled=!count(s);
 state.undo=null;if(valid||wasDone)save();
}

function resizeWorkout(id,delta,confirmed=false){
 const s=current();if(!s||selected>TODAY||!['planned','started'].includes(s.status)||!workoutInputsValid())return;
 const config=prescription(s,id),sets=getSets(s,id);if(config.sets+delta<1||config.sets+delta>12)return;
 const last=sets.at(-1);
 if(delta<0&&!confirmed&&(last.done||last.weight!==''||last.reps!=='')){
  showModal('Убрать подход?',`<p>${esc(exercise(id).name)} · подход ${sets.length}</p><p class="notice">${last.done?'Подход отмечен выполненным. ':''}${last.weight!==''?esc(kgLabel(last.weight)):'Вес не указан'}${last.reps?' × '+esc(last.reps):' · повторы не указаны'}. Запись этого подхода будет убрана. Остальные подходы сохранятся.</p><div class="modal-actions"><button class="btn secondary" data-action="close">Оставить</button><button class="btn danger" data-action="confirm-remove-set" data-id="${id}">Убрать подход</button></div>`);return;
 }
 if(confirmed)closeModal();
 mutate(delta>0?'Подход добавлен':'Подход убран',()=>resizeSets(s,id,delta));
}
function changeWeightUnit(id,unit){
 const s=current();if(!s||selected>TODAY||!['planned','started'].includes(s.status)||!['kg','lbs'].includes(unit)||inputUnit(s,id)===unit||!workoutInputsValid())return;
 mutate('Вес отображается в '+unit,()=>{s.weightUnits??={};s.weightUnits[id]=unit;});
}

function lastResult(set){return set?.done?`${kgLabel(set.weight)} × ${set.reps}`:'—';}
function thumbnail(e){return e.youtube?`<img src="https://i.ytimg.com/vi/${e.youtube}/hqdefault.jpg" alt="" loading="lazy">`:e.imageUrl?`<img src="${esc(e.imageUrl)}" alt="" loading="lazy">`:`<svg width="66" height="66" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1">${icons.sport}</svg>`;}
function catalogTags(value){return value.split(/[,;]+/).map(label=>label.trim()).filter(Boolean);}
function normalizeCatalogText(value){return value.toLocaleLowerCase('ru').replace(/ё/g,'е');}
function filterOptions(items,field){
 const labels=[...new Set(items.flatMap(e=>catalogTags(e[field])))].sort(nameOrder.compare);
 const options=new Map(labels.map(label=>[normalizeCatalogText(label),label]));
 for(const key of catalogFilters[field])if(!options.has(key))catalogFilters[field].delete(key);
 return options;
}
function filterOption(field,key,label){
 return `<label class="catalog-filter-option"><input type="checkbox" data-catalog-filter="${field}" value="${esc(key)}">${esc(label)}</label>`;
}
function muscleFilterOptions(options){
 const entries=[];
 for(const [group,children] of Object.entries(muscleGroups)){
  const keys=children.map(normalizeCatalogText).filter(key=>options.has(key))
   .sort((a,b)=>nameOrder.compare(options.get(a),options.get(b)));
  if(!keys.length)continue;
  const groupKey=normalizeCatalogText(group);
  if(options.has(groupKey))keys.unshift(groupKey);
  entries.push([group,`<details class="catalog-muscle-group">
   <summary>${group}</summary>
   <div class="catalog-muscle-options">
    <label class="catalog-filter-option"><input type="checkbox" data-muscle-group>Вся группа «${group}»</label>
    ${keys.map(key=>filterOption('muscle',key,key===groupKey?`${group} (без уточнения)`:options.get(key))).join('')}
   </div>
  </details>`]);
  for(const key of keys)options.delete(key);
 }
 for(const [key,label] of options)entries.push([label,filterOption('muscle',key,label)]);
 return entries.sort(([a],[b])=>nameOrder.compare(a,b)).map(([,html])=>html).join('');
}
function catalogFilter(field,label,options){
 return `<details class="catalog-filter">
  <summary class="btn secondary">${label}<span data-filter-count="${field}"></span></summary>
  <div class="catalog-filter-panel" role="group" aria-label="${label}">${options}</div>
 </details>`;
}
function library(){
 const items=catalog();
 const muscles=muscleFilterOptions(filterOptions(items,'muscle'));
 const equipment=[...filterOptions(items,'equipment')].map(([key,label])=>filterOption('equipment',key,label)).join('');
 return heading('Упражнения','Каталог упражнений: техника и оборудование',`<button class="btn" data-action="create-exercise">+ Добавить упражнение</button>`)+`
 <div class="toolbar catalog-toolbar">
  <input type="search" id="exercise-search" placeholder="Название, мышца или английский термин…" aria-label="Поиск упражнений" value="${esc(query)}">
  ${catalogFilter('muscle','Мышцы',muscles)}
  ${catalogFilter('equipment','Оборудование',equipment)}
  <button class="btn ghost small" data-action="clear-library-filters" hidden>Сбросить фильтры</button>
 </div>
 <div class="between small muted" style="margin-bottom:16px"><span id="exercise-count" aria-live="polite"></span><span>Muscle & Strength + личные упражнения</span></div>
 <div class="exercise-grid" id="exercise-results"></div>
 <nav id="exercise-pagination" class="catalog-pagination" aria-label="Страницы упражнений"></nav>
 <p class="notice">Ищи по русскому или английскому названию. Любое упражнение из каталога можно добавить в тренировку. Своё упражнение — через кнопку «Добавить упражнение».</p>`;
}
function libraryCards(items){return items.map(e=>`<article class="exercise-card"><button class="exercise-art" data-action="technique" data-id="${e.id}" aria-label="Как делать: ${esc(e.name)}">${thumbnail(e)}<span class="play">${e.youtube||e.vimeo?icon('play'):icon('search')}</span><span class="art-label">${e.youtube||e.vimeo?'Видео':e.imageUrl?'Иллюстрация':'Инструкция'}</span></button><div class="exercise-card-body"><span class="badge">${esc(e.muscle)}</span><h3><button class="row-link" data-action="technique" data-id="${e.id}">${esc(e.name)}</button></h3><div class="en">${esc(e.en)}</div><div class="between"><span class="tiny muted">${esc(e.equipment)}</span><button class="btn secondary small" data-action="technique" data-id="${e.id}">Как делать →</button></div><button class="subtle-link exercise-edit" data-action="edit-exercise" data-id="${e.id}">Редактировать карточку</button></div></article>`).join('')||'<div class="empty" style="grid-column:1/-1">В каталоге совпадений нет. Добавь упражнение по названию и ссылке.<br><button class="btn secondary section-space" data-action="create-exercise">+ Добавить упражнение</button></div>';}
function searchItems(q,items=catalog()){
 const tokens=normalizeCatalogText(q).trim().split(/\s+/).filter(Boolean);
 if(!tokens.length)return items;
 return items.filter(e=>{
  const searchable=normalizeCatalogText([e.name,e.en,e.muscle,e.equipment,e.aliases].join(' '));
  return tokens.every(token=>searchable.includes(token));
 });
}
function syncCatalogFilters(){
 for(const input of document.querySelectorAll('[data-catalog-filter]')){
  input.checked=catalogFilters[input.dataset.catalogFilter].has(input.value);
 }
 for(const input of document.querySelectorAll('[data-muscle-group]')){
  const children=[...input.closest('.catalog-muscle-group').querySelectorAll('[data-catalog-filter]')];
  const selected=children.filter(child=>child.checked).length;
  input.checked=selected===children.length;
  input.indeterminate=selected>0&&!input.checked;
 }
 for(const [field,values] of Object.entries(catalogFilters)){
  $(`[data-filter-count="${field}"]`).textContent=values.size?String(values.size):'';
 }
 $('[data-action="clear-library-filters"]').hidden=!(catalogFilters.muscle.size||catalogFilters.equipment.size);
}
function closeCatalogFilters(except){
 for(const filter of document.querySelectorAll('.catalog-filter[open]')){
  if(filter!==except)filter.open=false;
 }
}
function changeCatalogFilter(input){
 const inputs=input.hasAttribute('data-muscle-group')
  ?input.closest('.catalog-muscle-group').querySelectorAll('[data-catalog-filter]'):[input];
 for(const option of inputs){
  const filter=catalogFilters[option.dataset.catalogFilter];
  if(input.checked)filter.add(option.value);
  else filter.delete(option.value);
 }
 libraryPage=0;
 filterLibrary();
}
function filterLibrary(){
 const allItems=catalog();
 const items=searchItems(query,allItems).filter(e=>Object.entries(catalogFilters).every(([field,values])=>
  !values.size||catalogTags(e[field]).some(label=>values.has(normalizeCatalogText(label)))));
 const pages=Math.max(1,Math.ceil(items.length/LIBRARY_PAGE_SIZE));
 libraryPage=Math.max(0,Math.min(libraryPage,pages-1));
 const start=libraryPage*LIBRARY_PAGE_SIZE;
 syncCatalogFilters();
 $('#exercise-results').innerHTML=libraryCards(items.slice(start,start+LIBRARY_PAGE_SIZE));
 $('#exercise-count').textContent=items.length
  ?`${start+1}–${Math.min(start+LIBRARY_PAGE_SIZE,items.length)} из ${items.length} упражнений${items.length!==allItems.length?' · всего '+allItems.length:''}`
  :`Ничего не найдено · всего ${allItems.length} упражнений`;
 $('#exercise-pagination').innerHTML=pages>1?`<button class="btn secondary small" data-action="library-page" data-page="${libraryPage-1}" ${libraryPage===0?'disabled':''}>← Назад</button><span>Страница ${libraryPage+1} из ${pages}</span><button class="btn secondary small" data-action="library-page" data-page="${libraryPage+1}" ${libraryPage===pages-1?'disabled':''}>Далее →</button>`:'';
}
function program(){
 const templates=Object.entries(state.templates);
 const header=heading('Моя программа','Состав тренировок: упражнения, подходы и повторы',`<button class="btn" data-action="create-template">+ Создать тренировку</button>`);
 if(!templates.length)return header+`<div class="panel empty">
  <h2>Здесь можно создать свою программу тренировок</h2>
  <p>Нажми «Создать тренировку», чтобы добавить первое занятие в программу.</p>
 </div>`;
 return header+`<div class="workout-library">${templates.map(([id,t])=>`<section class="panel workout-template"><div class="panel-head"><div><h2>${esc(t.title)}</h2><p class="small muted" style="margin-top:5px">${esc(t.place)} · ${t.exercises.length} упр. · ~${t.minutes} мин</p></div><div class="inline"><button class="btn secondary small" data-action="edit-template" data-template="${esc(id)}">Редактировать</button><button class="icon-btn" data-action="copy-template" data-template="${esc(id)}" aria-label="Скопировать ${esc(t.title)}">⧉</button><button class="icon-btn danger" data-action="delete-template" data-template="${esc(id)}" aria-label="Удалить тренировку ${esc(t.title)}"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg></button></div></div><div class="panel-body">${t.desc?`<p class="template-description">${esc(t.desc)}</p>`:''}<ol class="template-exercises">${t.exercises.map(e=>`<li><span>${esc(exercise(e.id).name)}</span><span class="muted">${e.sets} × ${esc(e.reps)} · ${e.rest} с</span></li>`).join('')}</ol></div></section>`).join('')}</div>`;
}
function history(){const records=Object.entries(state.sessions).filter(([d,s])=>['done','partial','skipped','moved'].includes(s.status)).sort(([a],[b])=>b.localeCompare(a));return heading('История','Результаты, пропуски и изменения плана',`<button class="btn secondary" data-action="export">Экспорт</button>`)+`<div class="dashboard"><section class="panel"><div class="panel-head"><h2>Журнал тренировок</h2><span class="badge">${records.length} записей</span></div>${records.map(([d,s])=>`<div class="log-entry"><div class="between"><div><span class="tiny muted">${fmt(d,{day:'numeric',month:'long',weekday:'short'})}</span><h3 style="margin-top:5px"><a href="${link('workout',d)}">${esc(planFor(s).title)}</a></h3></div>${badge(s)}</div><div class="history-summary"><span>${esc(planFor(s).place)}</span>${count(s)?`<span>${count(s)} подходов</span>`:''}${s.duration?`<span>${s.duration} мин</span>`:''}</div>${s.reason?`<p>${esc(s.reason)}</p>`:''}${s.note?`<p>${esc(s.note)}</p>`:''}${s.movedTo?`<p>Перенесено на ${fmt(s.movedTo)}</p>`:''}${s.template!==s.originalTemplate?`<p>Исходный план: ${esc((s.originalPlan||templateFor(s.originalTemplate)).title)} · ${esc((s.originalPlan||templateFor(s.originalTemplate)).place)}</p>`:''}${s.revisions.length?`<p>${s.revisions.map(r=>esc(r)).join(' · ')}</p>`:''}<div class="inline wrap"><a class="subtle-link" href="${link('workout',d)}">${s.status==='skipped'?'Исправить запись':'Открыть запись'} →</a>${feedbackLink(s)}</div></div>`).join('')||'<div class="empty">Записей пока нет. Завершённые и пропущенные занятия появятся здесь.</div>'}</section><aside class="stack"><section class="panel"><div class="panel-head"><h2>Изменения в каталоге</h2></div><div class="panel-body">${state.events.length?state.events.slice(0,12).map(e=>`<div class="suggestion"><div class="tiny muted">${fmt(e.day)}</div><p>${esc(e.label)}</p></div>`).join(''):'<p class="small muted">Здесь появятся переносы, замены и исправления, в твоём журнале.</p>'}${state.undo?'<button class="btn secondary section-space" data-action="undo">Отменить последнее действие</button>':''}</div></section><div class="note">Записи сохраняются в аккаунте. Экспорт включает результаты, заметки и историю изменений.</div></aside></div>`;}
function nutrition(){return `<div class="nutrition-empty"><span class="badge">Следующий раздел</span><h1>Питание</h1><p>Питание будет отдельным разделом в главном меню сайта. Сначала проверим сценарии спорта, затем спроектируем дневник, план приёмов пищи и добавление продуктов.</p><a class="btn section-space" href="/sport#overview">К спорту ${icon('arrow')}</a></div>`;}
const modal=$('#modal');
function showModal(title,body,{wide=false}={}){modal.className=wide?'tech-dialog':'';modal.innerHTML=`<div class="modal-head"><h2 id="modal-title">${esc(title)}</h2><button class="icon-btn" data-action="close" aria-label="Закрыть">${icon('close')}</button></div><div class="modal-body">${body}</div>`;modal.setAttribute('aria-labelledby','modal-title');modal.showModal();}
function closeModal(){
 const draft=exerciseDraft;
 modal.close();
 modal.innerHTML='';
 exerciseDraft=null;
 if(draft?.returnToEditor){
  showModal(editorDraft.isNew?'Новая тренировка':'Редактировать тренировку',editorBody(),{wide:true});
  return;
 }
 editorDraft=null;
 if(draft?.returnToWorkout)workoutPicker(draft.workoutQuery);
 else if(draft?.returnToTechnique)technique(draft.id);
}
function technique(id){
 const e=exercise(id);if(!e)return;
 const external=sourceOnlyVideo(e),english=e.instructions&&!/[А-Яа-яЁё]/.test(e.instructions);
 const video=e.youtube||e.vimeo?`<div class="video-cover" id="video-cover">${thumbnail(e)}<div class="video-cta">${external?`<a class="btn" href="${esc(source(e))}" target="_blank" rel="noopener noreferrer">${icon('play')}Смотреть на Muscle & Strength ↗</a>`:`<button class="btn" data-action="load-video" data-id="${id}">${icon('play')}Смотреть технику</button>`}<p>${external?'Видео доступно на сайте источника':(e.youtube?'YouTube':'Vimeo')+' · нужен интернет'}</p></div></div>`:e.imageUrl?`<div class="instruction-image">${thumbnail(e)}</div>`:'';
 showModal(e.name,`<div class="between exercise-card-tools"><span class="small muted">${state.exerciseOverrides[id]?'Карточка изменена тобой':''}</span><button class="btn secondary small" data-action="edit-exercise" data-id="${id}">Редактировать карточку</button></div>${video}${external?'<p class="notice">Владелец видео ограничил встраивание. Ролик можно посмотреть на странице упражнения в Muscle & Strength.</p>':(e.youtube||e.vimeo)&&source(e)?`<p class="notice">Если проигрыватель недоступен, <a class="subtle-link" href="${esc(source(e))}" target="_blank" rel="noopener noreferrer">смотреть в источнике ↗</a></p>`:''}<div class="tech-grid section-space"><div><h3>Техника выполнения</h3>${english?'<p class="tiny muted">Инструкция на английском</p>':''}${e.tips.length?`<ol>${e.tips.map(t=>'<li>'+esc(t)+'</li>').join('')}</ol>`:'<p class="notice">Инструкция пока не добавлена. Её можно заполнить в редакторе карточки.</p>'}</div><div><h3>Об упражнении</h3><p style="margin-top:12px">${esc(e.en)}<br>${esc(e.muscle)}<br>${esc(e.equipment)}</p>${e.attribution?`<p class="notice">Источник: ${esc(e.attribution)}</p>`:''}${source(e)?`<a class="source-link" href="${esc(source(e))}" target="_blank" rel="noopener noreferrer">Страница упражнения ↗</a>`:''}${!external&&videoWatch(e)?`<a class="source-link" href="${esc(videoWatch(e))}" target="_blank" rel="noopener noreferrer">Открыть видео${e.youtube?' на YouTube':e.vimeo?' на Vimeo':''} ↗</a>`:''}</div></div>`,{wide:true});
}
function changeModal(){const s=current();if(!s)return;if(count(s)||s.status==='started'||Object.values(s.sets).flat().some(x=>x.weight!==''||x.reps!=='')){showModal('Тренировка уже начата','<p>В записи уже есть начало или результаты. Можно заменить отдельное ещё не выполненное упражнение. Для переноса или смены всего занятия сначала заверши текущую запись.</p><div class="modal-actions"><button class="btn" data-action="close">Понятно</button></div>');return;}showModal('Изменить тренировку',`<p>${fmt(selected)} · ${esc(planFor(s).title)}. Изменится только этот день. Исходный план сохранится в истории.</p><form id="change-form"><label class="section-space">Вариант<select name="template">${Object.entries(state.templates).map(([k,v])=>`<option value="${k}" ${k===s.template?'selected':''}>${esc(v.title)} · ${esc(v.place)} · ~${v.minutes} мин</option>`).join('')}</select></label><p class="notice">Домашний вариант — другой шаблон, а не автоматический эквивалент нагрузки в зале.</p><div class="modal-actions"><button type="button" class="btn secondary" data-action="move">Перенести на дату</button><button class="btn">Применить на этот день</button></div></form>`);}
function skipModal(){const s=current();if(!s||!workoutInputsValid())return;if(count(s)===total(s)){finishModal();return;}if(selected>TODAY){toast('Будущее занятие можно перенести или изменить.');return;}const partial=count(s)>0;showModal(partial?'Остановить тренировку':'Тренировки не было',`<p>${partial?'Выполненные подходы сохранятся. Занятие получит статус «Частично».':'Отметим пропуск, сохранив план. Причину можно не указывать.'}</p><form id="skip-form"><div class="reason-options">${['Не было времени','Самочувствие','Изменились планы','Без причины'].map((v,i)=>`<label><input type="radio" name="reason" value="${v}" ${i===3?'checked':''}>${v}</label>`).join('')}</div><label>Комментарий<textarea name="note" rows="3" maxlength="500" placeholder="По желанию"></textarea></label>${partial?'<label class="section-space">Сколько минут занимался<input name="duration" type="number" min="1" max="600" value="20" required></label>':''}<div class="modal-actions"><button type="button" class="btn secondary" data-action="close">Вернуться</button><button class="btn">${partial?'Сохранить часть тренировки':'Отметить пропуск'}</button></div></form>`);}
function moveModal(){closeModal();showModal('Перенести тренировку',`<p>Исходная дата останется в календаре с пометкой о переносе. Другие занятия не сдвигаются.</p><form id="move-form"><label class="section-space">Новая дата<input type="date" name="date" required value="${addDays(selected,1)}"></label><div class="modal-actions"><button type="button" class="btn secondary" data-action="close">Отмена</button><button class="btn">Перенести</button></div><p class="notice" id="form-error" role="alert"></p></form>`);}
function addModal(){if(!Object.keys(state.templates).length){openEditor();return;}showModal('Запланировать тренировку',`<form id="add-form"><div class="form-grid"><label>Дата<input name="date" type="date" required value="${selected}"></label><label>Тренировка<select name="template">${Object.entries(state.templates).map(([k,v])=>`<option value="${k}">${esc(v.title)} · ${esc(v.place)}</option>`).join('')}</select></label></div><p class="notice">На прошлую дату можно добавить занятие и записать фактические подходы.</p><p class="notice" id="form-error" role="alert"></p><div class="modal-actions"><button type="button" class="btn secondary" data-action="close">Отмена</button><button class="btn">Добавить в календарь</button></div></form>`);}
function finishModal(){const s=current();if(!s||!count(s)||!workoutInputsValid())return;const partial=count(s)<total(s),elapsed=s.duration||(s.startedAt?Math.max(1,Math.round((Date.now()-s.startedAt)/60000)):planFor(s).minutes);showModal(partial?'Сохранить частичную тренировку?':'Завершить тренировку',`<p>Отмечено ${count(s)} из ${total(s)} подходов. ${partial?'Неотмеченные подходы останутся невыполненными. Статус — «Частично».':'Все подходы выполнены. Результаты появятся в истории.'}</p><form id="finish-form"><label class="section-space">Фактическая длительность, мин<input type="number" name="duration" value="${Math.min(elapsed,600)}" min="1" max="600" required></label><div class="modal-actions"><button type="button" class="btn secondary" data-action="close">Продолжить</button><button class="btn">Сохранить результат</button></div></form>`);}
function matchModal(replaceId=null){if(replaceId){const s=current();if(getSets(s,replaceId).some(x=>x.done||x.weight!==''||x.reps!=='')){toast('У упражнения уже есть запись. Сначала исправь или удали её значения.');return;}}showModal(replaceId?'Заменить упражнение':'Подобрать по названию',`<p>${replaceId?'Выбери вариант под доступное оборудование. Замена изменит только этот день.':'Введи русское или английское название. В каталоге поиск идёт по подготовленному каталогу.'}</p><input id="match-search" class="section-space" type="search" placeholder="Например: жим ногами или leg press" aria-label="Название для подбора" data-replace="${replaceId||''}"><div id="match-results">${matchResults(catalog(),replaceId)}</div><a class="source-link" id="external-search" href="https://www.muscleandstrength.com/exercises" target="_blank" rel="noopener noreferrer">Открыть каталог Muscle & Strength ↗</a><p class="notice">Новое упражнение можно добавить в разделе «Упражнения»: укажи название и ссылку на Muscle & Strength или заполни карточку вручную.</p>`);}
function matchResults(items,replaceId){return items.filter(e=>!replaceId||!idsFor(current()).includes(e.id)).map(e=>`<div class="search-result"><div><h3>${esc(e.name)}</h3><p>${esc(e.en)} · ${esc(e.equipment)}</p></div><button class="btn secondary small" data-action="${replaceId?'confirm-replace':'technique'}" data-id="${e.id}" ${replaceId?'data-old="'+replaceId+'"':''}>${replaceId?'Выбрать':'Превью'}</button></div>`).join('')||'<p class="section-space">Совпадений в каталоге нет.</p>';}
function setTimer(seconds,start=false){timerRemaining=seconds;timerEnd=start?Date.now()+seconds*1000:0;updateTimer();}
function updateTimer(){if(!$('#timer-number'))return;const seconds=timerEnd?Math.max(0,Math.ceil((timerEnd-Date.now())/1000)):timerRemaining;$('#timer-number').textContent=`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;$('#timer-toggle').textContent=timerEnd?'Пауза':'Старт';$('#timer-label').textContent=timerEnd?'Можно закрыть карточку — отсчёт продолжится':'Запускается после отметки подхода';if(timerEnd&&seconds===0){timerEnd=0;timerRemaining=0;toast('Отдых завершён');$('#timer-label').textContent='Отдых завершён';$('#timer-toggle').textContent='Старт';}}
setInterval(updateTimer,500);
function exportData(){const blob=new Blob([JSON.stringify({...state,undo:null},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`sport-journal-${TODAY}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function calendar(){
 const tabs=`<div class="calendar-tabs" role="tablist" aria-label="Планирование тренировок"><button role="tab" aria-selected="${calendarView==='month'}" data-action="calendar-tab" data-value="month">Календарь</button><button role="tab" aria-selected="${calendarView==='schedule'}" data-action="calendar-tab" data-value="schedule">Расписание</button></div>`;
 return heading('Календарь',calendarView==='schedule'?'Тренировки по дням недели':'Запланированные занятия и результаты',calendarView==='month'?'<button class="btn secondary" data-action="add">+ Тренировка</button>':'')+tabs+(calendarView==='schedule'?schedulePage():monthCalendar());
}
function schedulePage(){
 const prefs=state.preferences,start=prefs.scheduleStart||TODAY,end=prefs.scheduleEnd||addDays(start,27);
 return `<section class="panel schedule-panel"><form id="schedule-form"><div class="panel-body"><h2>Недельное расписание</h2><div class="schedule-week">${[1,2,3,4,5,6,0].map(day=>`<label class="schedule-row"><span>${['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота'][day]}</span><select name="week-${day}" aria-label="Тренировка: ${['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота'][day]}"><option value="">Отдых</option>${Object.entries(state.templates).map(([id,t])=>`<option value="${esc(id)}" ${prefs.week[day]===id?'selected':''}>${esc(t.title)} · ${esc(t.place)}</option>`).join('')}</select></label>`).join('')}</div><div class="form-grid schedule-details"><label>Начало периода<input name="start" type="date" value="${start}" required></label><label>Конец периода<input name="end" type="date" value="${end}" required></label><label>Время тренировки<input name="time" type="time" value="${esc(prefs.time)}" required></label><label>Цель<input name="goal" maxlength="80" value="${esc(prefs.goal)}" required></label></div><p class="notice">Календарь заполнится на выбранный период. Дни с результатами и ручными изменениями сохранятся. Автоматически назначенные занятия обновятся по этому расписанию.</p><p class="notice" id="schedule-error" role="alert"></p><div class="modal-actions"><button class="btn">Сохранить и заполнить календарь</button></div></div></form></section>`;
}
function editorId(){return 'w_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8);}
function openEditor(id=null,copy=false){
 const original=id?templateFor(id):{title:'',place:'В зале',minutes:45,desc:'',exercises:[]};
 editorDraft={id:!id||copy?editorId():id,plan:clone(original),isNew:!id||copy};
 if(copy)editorDraft.plan.title+=' · копия';editorPalette=!id;editorQuery='';
 showModal(editorDraft.isNew?'Новая тренировка':'Редактировать тренировку',editorBody(),{wide:true});
}
function captureEditor(){
 if(!editorDraft||!$('#template-form'))return;
 const form=$('#template-form'),t=editorDraft.plan;
 for(const key of ['title','place','desc'])t[key]=form.elements[key].value;
 t.minutes=Number(form.elements.minutes.value);
 t.exercises.forEach((e,index)=>{for(const key of ['sets','reps','rest','note']){const el=form.elements['exercise-'+index+'-'+key];if(el)e[key]=['sets','rest'].includes(key)?Number(el.value):el.value;}});
}
function refreshEditor(){captureEditor();$('.modal-body').innerHTML=editorBody();}
function editorBody(){
 const t=editorDraft.plan;
 return `<form id="template-form"><div class="form-grid"><label class="full">Название<input name="title" maxlength="100" value="${esc(t.title)}" placeholder="Например, Спина и плечи" required></label><label>Где занимаешься<input name="place" maxlength="80" value="${esc(t.place)}" placeholder="Дома или в зале" required></label><label>Длительность, мин<input type="number" name="minutes" min="1" max="600" value="${t.minutes}" required></label><label class="full">Описание<textarea name="desc" maxlength="2000" rows="2" placeholder="Что входит в тренировку и на что обратить внимание">${esc(t.desc)}</textarea></label></div><div class="between section-space"><h3>Упражнения</h3><button type="button" class="btn secondary small" data-action="editor-palette">+ Добавить упражнение</button></div><div class="editor-exercises">${t.exercises.map((e,i)=>`<section class="editor-exercise"><div class="between"><h3><span class="muted">${i+1}.</span> ${esc(exercise(e.id).name)}</h3><div class="inline"><button type="button" class="icon-btn" data-action="editor-up" data-index="${i}" aria-label="Поднять ${esc(exercise(e.id).name)}" ${i===0?'disabled':''}>↑</button><button type="button" class="icon-btn" data-action="editor-down" data-index="${i}" aria-label="Опустить ${esc(exercise(e.id).name)}" ${i===t.exercises.length-1?'disabled':''}>↓</button><button type="button" class="icon-btn" data-action="editor-remove" data-index="${i}" aria-label="Удалить ${esc(exercise(e.id).name)}">×</button></div></div><div class="prescription-fields"><label>Подходы<input name="exercise-${i}-sets" type="number" min="1" max="12" step="1" value="${e.sets}" required></label><label>Повторы<input name="exercise-${i}-reps" value="${esc(e.reps)}" pattern="[0-9]{1,3}((–|-)[0-9]{1,3})?" placeholder="8–12" required></label><label>Отдых, сек<input name="exercise-${i}-rest" type="number" min="0" max="600" step="1" value="${e.rest}" required></label></div><label>Заметка<input name="exercise-${i}-note" maxlength="500" value="${esc(e.note||'')}" placeholder="По желанию"></label>${source(exercise(e.id))?`<a class="source-link" href="${esc(source(exercise(e.id)))}" target="_blank" rel="noopener noreferrer">Техника упражнения ↗</a>`:''}</section>`).join('')||'<p class="notice">Добавь упражнения в нужном порядке.</p>'}</div>${editorPalette?`<div class="editor-picker"><label>Поиск упражнения<input id="editor-search" type="search" placeholder="Название или мышца" value="${esc(editorQuery)}"></label><div id="editor-results">${editorResults()}</div></div>`:''}<p class="notice" id="editor-error" role="alert"></p><p class="notice">Изменения обновят все будущие занятия с этой тренировкой. Сегодняшние, прошедшие и занятия с введёнными результатами сохранят свой состав.</p><div class="modal-actions"><button type="button" class="btn secondary" data-action="close">Отмена</button><button class="btn" ${!t.exercises.length?'disabled':''}>Сохранить тренировку</button></div></form>`;
}
function exercisePickerResults({query,excluded,action,canAdd,context,canCreate=true}){
 const items=searchItems(query).filter(e=>!excluded.includes(e.id));
 return `<div class="picker-matches">`+(items.slice(0,30).map(e=>`<div class="search-result">
  <div><h3>${esc(e.name)}</h3><p>${esc(e.equipment)} · ${esc(e.muscle)}</p></div>
  <button type="button" class="btn secondary small" data-action="${action}" data-id="${esc(e.id)}" ${canAdd(e.id)?'':'disabled'}>Добавить</button>
 </div>`).join('')||'<p class="notice">Нет подходящих упражнений в каталоге.</p>')+
 (items.length>30?`<p class="notice">Показаны первые 30 из ${items.length}. Уточни название, мышцу или инвентарь.</p>`:'')+
 `</div><div class="picker-create"><button type="button" class="btn secondary small" data-action="create-exercise"
  data-context="${context}" ${canCreate?'':'disabled'}>+ Создать упражнение</button></div>`;
}
function editorResults(){
 const excluded=editorDraft.plan.exercises.map(e=>e.id);
 return exercisePickerResults({query:editorQuery,excluded,action:'editor-add',context:'editor',
  canAdd:()=>excluded.length<WORKOUT_EXERCISE_LIMIT});
}
function workoutTemplateForAddition(session){
 if(session&&selected<=TODAY&&['planned','started'].includes(session.status))return state.templates[session.template];
}
function canAddWorkoutExercise(id){
 const s=current(),template=workoutTemplateForAddition(s);
 return !!template&&planFor(s).exercises.length<WORKOUT_EXERCISE_LIMIT&&
  !idsFor(s).includes(id)&&(template.exercises.length<WORKOUT_EXERCISE_LIMIT||template.exercises.some(e=>e.id===id));
}
function workoutPickerResults(query){
 return exercisePickerResults({query,excluded:idsFor(current()),action:'workout-add-exercise',context:'workout',
  canAdd:canAddWorkoutExercise,canCreate:canAddWorkoutExercise(null)});
}
function workoutPicker(query=''){
 const s=current(),template=workoutTemplateForAddition(s);
 if(!template||!workoutInputsValid())return;
 if(planFor(s).exercises.length>=WORKOUT_EXERCISE_LIMIT){toast('В тренировке уже 50 упражнений.');return;}
 showModal('Добавить упражнение',`
  <p>Упражнение появится в этом занятии и в следующих тренировках по шаблону «${esc(template.title)}».</p>
  ${template.exercises.length>=WORKOUT_EXERCISE_LIMIT?'<p class="notice">В шаблоне уже 50 упражнений. Можно вернуть упражнение из шаблона, которого сейчас нет в занятии.</p>':''}
  <label class="section-space">Поиск упражнения<input id="workout-exercise-search" type="search" value="${esc(query)}"
   placeholder="Название, мышца или инвентарь" autofocus></label>
  <div id="workout-picker-results">${workoutPickerResults(query)}</div>`);
}
function addWorkoutExercise(id,definition=null){
 if(!canAddWorkoutExercise(id)||!workoutInputsValid()||(!definition&&!exercise(id)))return;
 const s=current(),template=state.templates[s.template];
 const existing=template.exercises.find(item=>item.id===id);
 exerciseDraft=null;
 closeModal();
 mutate(existing?'Упражнение добавлено в занятие':'Упражнение добавлено в занятие и программу',()=>{
  if(definition)state.exercises[id]=clone(definition);
  const config=existing||defaultPrescription(id);
  s.plan.exercises.push({...config});
  delete s.customIds;
  delete s.sets[id];
  s.manual=true;
  if(!existing){
   template.exercises.push(config);
   refreshFuture(s.template);
  }
 });
 $(`[data-exercise="${id}"] .exercise-title button`)?.focus();
}
function refreshFuture(id){for(const [day,session] of Object.entries(state.sessions)){if(day<=TODAY||session.template!==id||session.status!=='planned'||session.startedAt!=null||Object.values(session.sets).flat().some(s=>s.done||s.weight!==''||s.reps!==''))continue;session.plan=clone(state.templates[id]);session.sets={};session.weightUnits={};delete session.customIds;}}
function deleteTemplate(id){const t=templateFor(id);showModal('Удалить тренировку?',`<p>«${esc(t.title)}» исчезнет из программы и недельного расписания. Уже назначенные занятия и результаты останутся в календаре.</p><div class="modal-actions"><button class="btn secondary" data-action="close">Отмена</button><button class="btn danger-fill" data-action="confirm-delete-template" data-template="${esc(id)}">Удалить тренировку</button></div>`);}
function openExercise(context=null,id=null){
 const fromEditor=context==='editor',fromWorkout=context==='workout';
 const workoutQuery=fromWorkout?$('#workout-exercise-search').value:'';
 if(fromEditor)captureEditor();
 exerciseDraft={id:id||'e_'+editorId(),returnToEditor:fromEditor,returnToWorkout:fromWorkout,workoutQuery,
  returnToTechnique:!!id&&modal.open,stage:id?'manual':'source',
  definition:id?clone(exerciseDefinition(id)):{name:fromEditor?editorQuery:fromWorkout?workoutQuery:query,
   en:'',muscle:'',equipment:'',instructions:'',sourceUrl:'',videoUrl:'',imageUrl:'',attribution:'',licenseUrl:'',bodyweight:false},error:''};
 if(modal.open)modal.close();
 showModal(id?'Редактировать упражнение':'Добавить упражнение',exerciseBody(),{wide:true});
}
function exerciseBody(){const d=exerciseDraft,e=d.definition;
 if(d.stage==='source')return `<form id="exercise-source-form"><p class="notice">Укажи название и ссылку на конкретное упражнение. Загрузим данные и покажем карточку перед сохранением.</p><label class="section-space">Название упражнения<input name="name" maxlength="120" required value="${esc(e.name)}" placeholder="Например, Болгарские выпады"></label><label class="section-space">Ссылка на Muscle & Strength<input name="url" type="url" maxlength="2000" value="${esc(e.sourceUrl)}" placeholder="https://www.muscleandstrength.com/exercises/…"></label><p class="notice">Если ссылки нет, оставь поле пустым — дальше можно заполнить карточку вручную.</p><p class="notice" id="exercise-error" role="alert"></p><div class="modal-actions"><button type="button" class="btn secondary" data-action="close">${d.returnToEditor||d.returnToWorkout?'К тренировке':'Отмена'}</button><button class="btn">Продолжить</button></div></form>`;
 const preview=ownExercise(d.id,e);
 if(d.stage==='review')return `<p class="notice">Данные загружены. Проверь вариант упражнения и описание техники.</p><div class="import-preview">${preview.youtube||preview.vimeo||e.imageUrl?`<div class="import-art">${thumbnail(preview)}</div>`:''}<h3>${esc(e.name)}</h3><p class="small muted">${esc(e.en)}</p><p>${esc(e.muscle)} · ${esc(e.equipment)}</p><a class="source-link" href="${esc(e.sourceUrl)}" target="_blank" rel="noopener noreferrer">Открыть Muscle & Strength ↗</a><details class="section-space"><summary>Описание техники</summary><p class="import-instructions">${esc(e.instructions||'Описание не найдено — добавь его вручную.')}</p></details></div><form id="exercise-confirm-form"><p class="notice" id="exercise-error" role="alert"></p><div class="modal-actions"><button type="button" class="btn secondary" data-action="exercise-manual">Исправить вручную</button><button class="btn">${d.returnToEditor||d.returnToWorkout?'Сохранить и добавить в тренировку':'Сохранить в каталог'}</button></div></form>`;
 return `${d.error?`<p class="warning" role="alert">${esc(d.error)}</p>`:''}<form id="exercise-form">${BOOT.catalog?.[d.id]?'<p class="notice">Правки сохраняются в твоём аккаунте и используются во всех тренировках с этим упражнением.</p>':''}<div class="form-grid"><label class="full">Название упражнения<input name="name" maxlength="120" value="${esc(e.name)}" required></label><label class="full">Английское название<input name="en" maxlength="120" value="${esc(e.en)}"></label><label>Мышцы<input name="muscle" maxlength="80" value="${esc(e.muscle)}" placeholder="Например, Ноги" required></label><label>Оборудование<input name="equipment" maxlength="80" value="${esc(e.equipment)}" placeholder="Например, Гантели" required></label><label class="full">Описание техники<textarea aria-label="Описание техники" name="instructions" maxlength="4000" rows="5" placeholder="Каждый шаг с новой строки">${esc(e.instructions)}</textarea></label><label class="full">Ссылка на инструкцию<input type="url" name="sourceUrl" maxlength="2000" value="${esc(e.sourceUrl)}"></label><label class="full">Ссылка на видео<input type="url" name="videoUrl" maxlength="2000" value="${esc(e.videoUrl)}" placeholder="Например, https://www.youtube.com/watch?v=…"></label><label class="full">Ссылка на изображение<input type="url" name="imageUrl" maxlength="2000" value="${esc(e.imageUrl)}"></label></div><label class="checkbox-line section-space"><input name="bodyweight" type="checkbox" ${e.bodyweight?'checked':''}>Без дополнительного веса</label><p class="notice" id="exercise-error" role="alert"></p>${state.exerciseOverrides[d.id]?`<button type="button" class="subtle-link section-space" data-action="reset-exercise" data-id="${d.id}">Восстановить карточку из каталога</button>`:''}<div class="modal-actions"><button type="button" class="btn secondary" data-action="close">${d.returnToEditor||d.returnToWorkout?'К тренировке':'Отмена'}</button><button class="btn">${d.returnToEditor||d.returnToWorkout?'Сохранить и добавить в тренировку':'Сохранить карточку'}</button></div></form>`;
}
async function importExercise(form){const data=new FormData(form),d=exerciseDraft;d.definition.name=data.get('name').trim();d.definition.sourceUrl=data.get('url').trim();if(!d.definition.name){$('#exercise-error').textContent='Укажи название упражнения.';return;}if(!d.definition.sourceUrl){d.stage='manual';$('.modal-body').innerHTML=exerciseBody();return;}const button=form.querySelector('button[type="submit"],button.btn:last-child');button.disabled=true;button.textContent='Загружаю данные…';try{const cookie=document.cookie.split('; ').find(v=>v.startsWith('csrf_token='));const response=await fetch('/sport/api/exercises/import',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':cookie?decodeURIComponent(cookie.slice(11)):''},body:JSON.stringify({name:d.definition.name,url:d.definition.sourceUrl})});const result=await response.json();if(!response.ok)throw new Error(result.detail||'Не удалось загрузить описание. Заполни карточку вручную.');d.definition=result.exercise;d.stage='review';}catch(error){d.error=error.message||'Нет связи с источником. Заполни карточку вручную.';d.stage='manual';}if(exerciseDraft===d&&modal.open)$('.modal-body').innerHTML=exerciseBody();}
function storeExercise(data=null){const d=exerciseDraft;if(data){for(const key of ['name','en','muscle','equipment','instructions','sourceUrl','videoUrl','imageUrl'])d.definition[key]=data.get(key).trim();d.definition.bodyweight=data.has('bodyweight');}if(!d.definition.name||!d.definition.muscle||!d.definition.equipment){$('#exercise-error').textContent='Укажи название, мышцы и оборудование.';return;}for(const key of ['sourceUrl','videoUrl','imageUrl'])if(d.definition[key]){try{const u=new URL(d.definition[key]);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error();}catch{$('#exercise-error').textContent='Ссылки должны начинаться с https:// или http://.';return;}}
 if(d.returnToWorkout){
  if(Object.keys(state.exercises).length>=500){$('#exercise-error').textContent='В личном каталоге уже 500 упражнений.';return;}
  addWorkoutExercise(d.id,d.definition);
  return;
 }
 mutate('Упражнение сохранено в каталоге',()=>{if(BOOT.catalog?.[d.id]){const changes=Object.fromEntries(Object.entries(d.definition).filter(([key,value])=>value!==(BOOT.catalog[d.id][key]??'')));if(Object.keys(changes).length)state.exerciseOverrides[d.id]=changes;else delete state.exerciseOverrides[d.id];}else state.exercises[d.id]=clone(d.definition);});if(d.returnToEditor&&editorDraft.plan.exercises.length<WORKOUT_EXERCISE_LIMIT&&!editorDraft.plan.exercises.some(e=>e.id===d.id)){editorDraft.plan.exercises.push(defaultPrescription(d.id));editorQuery='';editorPalette=true;}closeModal();}
document.addEventListener('click',ev=>{if(standalone){const a=ev.target.closest('a[href]');if(a&&!a.target){const u=new URL(a.href),file=u.pathname.split('/').pop(),routes={ 'index.html':'overview','calendar.html':'calendar','workout.html':'workout','exercises.html':'exercises','program.html':'program','history.html':'history','nutrition.html':'nutrition' };if(routes[file]&&!u.pathname.includes('/jobs/')){ev.preventDefault();location.hash=routes[file]+u.search;return;}}}const b=ev.target.closest('[data-action]');if(!b)return;const a=b.dataset.action;if(b.dataset.date&&a!=='day')selected=b.dataset.date;switch(a){case'add-set':resizeWorkout(b.dataset.id,1);break;case'remove-set':resizeWorkout(b.dataset.id,-1);break;case'confirm-remove-set':resizeWorkout(b.dataset.id,-1,true);break;case'weight-unit':changeWeightUnit(b.dataset.id,b.dataset.unit);break;case'library-page':libraryPage=Number(b.dataset.page);filterLibrary();$('#exercise-results').scrollIntoView({block:'start'});break;case'workout-picker':workoutPicker();break;
case'workout-add-exercise':addWorkoutExercise(b.dataset.id);break;
case'clear-library-filters':for(const filter of Object.values(catalogFilters))filter.clear();libraryPage=0;$('#exercise-search').focus();filterLibrary();break;
case'create-exercise':openExercise(b.dataset.context);break;case'edit-exercise':openExercise(null,b.dataset.id);break;case'reset-exercise':{const id=b.dataset.id;exerciseDraft=null;closeModal();mutate('Исходная карточка восстановлена',()=>{delete state.exerciseOverrides[id];});technique(id);break;}case'exercise-manual':exerciseDraft.stage='manual';$('.modal-body').innerHTML=exerciseBody();break;case'delete-template':deleteTemplate(b.dataset.template);break;case'confirm-delete-template':{const id=b.dataset.template;closeModal();mutate('Тренировка удалена из программы',()=>{delete state.templates[id];state.deletedTemplates.push(id);state.preferences.week=Object.fromEntries(Object.entries(state.preferences.week).filter(([,key])=>key!==id));state.preferences.days=Object.keys(state.preferences.week).map(Number);});break;}case'calendar-tab':location.hash='calendar'+(b.dataset.value==='schedule'?'?view=schedule':'');break;case'create-template':openEditor();break;case'edit-template':openEditor(b.dataset.template);break;case'copy-template':openEditor(b.dataset.template,true);break;case'editor-palette':captureEditor();editorPalette=!editorPalette;$('.modal-body').innerHTML=editorBody();break;case'editor-add':captureEditor();if(editorDraft.plan.exercises.length<WORKOUT_EXERCISE_LIMIT)editorDraft.plan.exercises.push(defaultPrescription(b.dataset.id));editorQuery='';$('.modal-body').innerHTML=editorBody();break;case'editor-remove':captureEditor();editorDraft.plan.exercises.splice(Number(b.dataset.index),1);$('.modal-body').innerHTML=editorBody();break;case'editor-up':case'editor-down':{captureEditor();const i=Number(b.dataset.index),j=i+(a==='editor-up'?-1:1),items=editorDraft.plan.exercises;if(j>=0&&j<items.length)[items[i],items[j]]=[items[j],items[i]];$('.modal-body').innerHTML=editorBody();break;}case'close':closeModal();break;case'retry-save':saveError=null;if(!saving)savePromise=drainSaves();break;case'reload-state':exportData();forgetDraft();pendingSave=null;saveError=null;saving=false;location.reload();break;case'recover-draft':recoverDraft();break;case'discard-draft':forgetDraft();closeModal();break;case'export-old-draft':{const d=readDraft();if(d){const blob=new Blob([JSON.stringify(d,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='sport-recovery.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}break;}case'undo':undo();break;case'change':changeModal();break;case'skip':skipModal();break;case'move':moveModal();break;case'add':addModal();break;case'finish':finishModal();break;case'day':selected=b.dataset.date;month=selected.slice(0,7);render();break;case'today':selected=TODAY;month=TODAY.slice(0,7);render();break;case'month-prev':case'month-next':{const v=date(month+'-01');v.setUTCMonth(v.getUTCMonth()+(a==='month-next'?1:-1));month=iso(v).slice(0,7);render();break;}case'technique':if(modal.open)closeModal();technique(b.dataset.id);break;case'load-video':{const e=exercise(b.dataset.id);if(sourceOnlyVideo(e))break;$('#video-cover').innerHTML=`<iframe title="Техника: ${esc(e.name)}" src="${esc(videoEmbed(e))}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;break;}case'timer-set':setTimer(Number(b.dataset.seconds));break;case'timer-reset':setTimer(90);break;case'timer-toggle':if(timerEnd){timerRemaining=Math.max(0,Math.ceil((timerEnd-Date.now())/1000));timerEnd=0;}else timerEnd=Date.now()+(timerRemaining||90)*1000;updateTimer();break;case'restore':mutate('Тренировка возвращена в план',()=>{const s=current();s.revisions.push('Пропуск отменён: '+(s.reason||'без причины'));s.status='planned';delete s.reason;});break;case'reopen':mutate('Запись открыта для исправления',()=>{const s=current();s.status=count(s)?'started':'planned';if(s.reason){s.revisions.push('До исправления: '+s.reason);delete s.reason;}});break;case'match':matchModal();break;case'replace-exercise':matchModal(b.dataset.id);break;case'confirm-replace':{const old=b.dataset.old,id=b.dataset.id;closeModal();mutate('Упражнение заменено',()=>{const s=current();s.plan.exercises=s.plan.exercises.map(e=>e.id===old?defaultPrescription(id):e);delete s.sets[old];delete s.sets[id];if(s.weightUnits){delete s.weightUnits[old];delete s.weightUnits[id];}delete s.customIds;s.revisions.push(exercise(old).name+' → '+exercise(id).name);s.manual=true;});break;}case'export':exportData();break;}});
document.addEventListener('input',ev=>{const el=ev.target;if(el.id==='workout-exercise-search'){$('#workout-picker-results').innerHTML=workoutPickerResults(el.value);return;}if(el.id==='editor-search'){editorQuery=el.value;$('#editor-results').innerHTML=editorResults();return;}if(el.matches('[data-field="weight"],[data-field="reps"]')){editSetField(el);}else if(el.id==='session-note'){current().note=el.value;state.undo=null;save();}else if(el.id==='exercise-search'){query=el.value;libraryPage=0;filterLibrary();}else if(el.id==='match-search'){const items=searchItems(el.value);$('#match-results').innerHTML=matchResults(items,el.dataset.replace||null);$('#external-search').href=el.value.trim()?'https://www.google.com/search?q='+encodeURIComponent('site:muscleandstrength.com/exercises/ '+el.value.trim()):'https://www.muscleandstrength.com/exercises';$('#external-search').textContent=el.value.trim()?'Найти на Muscle & Strength через Google ↗':'Открыть каталог Muscle & Strength ↗';}});
document.addEventListener('focusout',ev=>{const el=ev.target;if(!el.matches('[data-field="weight"]')||!el.checkValidity())return;const s=current();if(!s||!['planned','started'].includes(s.status))return;el.value=weightEntry(getSets(s,el.dataset.id)[Number(el.dataset.index)].weight,inputUnit(s,el.dataset.id));});
document.addEventListener('change',ev=>{const el=ev.target;if(el.matches('[data-field="done"]')){const s=current();if(!s||selected>TODAY||!['planned','started'].includes(s.status))return;const e=exercise(el.dataset.id),set=getSets(s,e.id)[Number(el.dataset.index)];if(el.checked){const row=el.closest('.set-grid'),inputs=[...row.querySelectorAll('[data-field=weight],[data-field=reps]')];if(set.weight===''&&e.weight===0){set.weight='0';inputs[0].value='0';}if(set.weight===''||set.reps===''||!inputs.every(x=>x.checkValidity())){el.checked=false;toast('Введи корректный вес и число повторов этого подхода');return;}if(!s.startedAt)s.startedAt=Date.now();s.status='started';setTimer(prescription(s,e.id).rest,true);}set.done=el.checked;state.undo=null;save();render();}else if(el.id==='feel'){current().feel=el.value;state.undo=null;save();}else if(el.matches('[data-catalog-filter],[data-muscle-group]')){changeCatalogFilter(el);}});
document.addEventListener('click',ev=>{
 if(page==='exercises')closeCatalogFilters(ev.target.closest('.catalog-filter'));
});
document.addEventListener('keydown',ev=>{
 if(ev.target.id==='editor-search'&&ev.key==='Enter')ev.preventDefault();
 if(ev.key!=='Escape'||modal.open||page!=='exercises')return;
 const filter=$('.catalog-filter[open]');
 if(filter){
  closeCatalogFilters();
  filter.querySelector('summary').focus();
 }
});
document.addEventListener('submit',ev=>{if(!ev.target.matches('dialog form,#schedule-form'))return;ev.preventDefault();const f=ev.target,data=new FormData(f),s=current();switch(f.id){case'exercise-source-form':importExercise(f);break;case'exercise-form':storeExercise(data);break;case'exercise-confirm-form':storeExercise();break;case'template-form':{captureEditor();const d=editorDraft;if(!d.plan.exercises.length)return;for(const e of d.plan.exercises){const values=e.reps.replace('-','–').split('–').map(Number);if(!values.every(v=>Number.isInteger(v)&&v>=1&&v<=500)||values[0]>values.at(-1)){$('#editor-error').textContent='Повторы: число или диапазон от 1 до 500, например 8–12.';return;}}d.plan.title=d.plan.title.trim();d.plan.place=d.plan.place.trim();if(!d.plan.title||!d.plan.place){$('#editor-error').textContent='Укажи название и место тренировки.';return;}closeModal();mutate(d.isNew?'Тренировка создана':'Состав тренировки сохранён',()=>{state.templates[d.id]=clone(d.plan);if(!d.isNew)refreshFuture(d.id);});editorDraft=null;break;}case'schedule-form':{const start=data.get('start'),end=data.get('end'),span=Math.round((date(end)-date(start))/86400000);if(!Number.isFinite(span)||span<0||span>=366){$('#schedule-error').textContent='Выбери период от одного дня до одного года.';return;}const week=Object.fromEntries([1,2,3,4,5,6,0].map(d=>[String(d),data.get('week-'+d)]).filter(([,id])=>id));mutate('Расписание сохранено: '+fmt(start)+' — '+fmt(end),()=>{state.preferences={...state.preferences,goal:data.get('goal').trim()||state.preferences.goal,time:data.get('time'),days:Object.keys(week).map(Number),week,scheduleStart:start,scheduleEnd:end};for(let n=0;n<=span;n++){const d=addDays(start,n),old=current(d),key=week[dayOf(d)];if(old&&(old.manual||old.status!=='planned'||old.startedAt||Object.values(old.sets).flat().some(x=>x.weight!==''||x.reps!=='')))continue;if(key)state.sessions[d]=newSession(key);else if(old)delete state.sessions[d];}});break;}case'change-form':{const k=data.get('template');closeModal();if(k===s.template&&s.status!=='skipped'&&JSON.stringify(s.plan)===JSON.stringify(templateFor(k)))return;mutate('Вариант тренировки изменён',()=>{s.revisions.push(planFor(s).title+' → '+templateFor(k).title+(s.reason?' · до этого пропуск: '+s.reason:''));s.template=k;s.plan=clone(templateFor(k));s.status='planned';s.sets={};s.weightUnits={};delete s.customIds;delete s.reason;s.manual=true;});break;}case'skip-form':{const reason=data.get('reason'),note=data.get('note'),duration=Number(data.get('duration'));closeModal();timerEnd=0;mutate(count(s)?'Сохранена частичная тренировка':'Отмечен пропуск тренировки',()=>{s.status=count(s)?'partial':'skipped';s.reason=reason==='Без причины'?'':reason;if(note)s.note=(s.note?s.note+'\n':'')+note;if(count(s))s.duration=duration;s.manual=true;});break;}case'move-form':{const d=data.get('date');if(d===selected){$('#form-error').textContent='Выбери другую дату.';return;}if(current(d)){$('#form-error').textContent='На эту дату уже есть запись. Выбери свободный день.';return;}closeModal();mutate('Тренировка перенесена на '+fmt(d),()=>{state.sessions[d]={...clone(s),workoutId:s.workoutId||newWorkoutId(),status:'planned',manual:true,movedFrom:selected};s.workoutId=newWorkoutId();s.status='moved';s.movedTo=d;s.manual=true;});break;}case'add-form':{const d=data.get('date'),k=data.get('template');if(current(d)){$('#form-error').textContent='На эту дату уже есть запись. Измени её через календарь.';return;}closeModal();mutate('Тренировка добавлена на '+fmt(d),()=>{state.sessions[d]=newSession(k,true);selected=d;month=d.slice(0,7);},d);break;}case'finish-form':{const duration=Number(data.get('duration'));closeModal();timerEnd=0;mutate('Результат тренировки сохранён',()=>{s.status=count(s)===total(s)?'done':'partial';s.duration=duration;s.manual=true;});break;}}});
modal.addEventListener('cancel',ev=>{ev.preventDefault();if(!$('#draft-recovery-error')||!saving)closeModal();});
window.addEventListener('beforeunload',event=>{if(saving||pendingSave||saveError){event.preventDefault();event.returnValue='';}});
window.addEventListener('storage',event=>{if(event.key===DRAFT_KEY){saveError=new Error('Журнал открыт в другой вкладке. Перед продолжением скачай черновик и обнови страницу.');saveError.status=409;updateStorage();}});
function readRoute(){const [route,q='']=location.hash.slice(1).split('?');if(['overview','calendar','workout','exercises','program','history','nutrition'].includes(route))page=route;const routeParams=new URLSearchParams(q);calendarView=routeParams.get('view')==='schedule'?'schedule':'month';const d=routeParams.get('date');selected=d&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(date(d))?d:TODAY;month=selected.slice(0,7);document.title=(page==='nutrition'?'Питание':'Спорт')+' · zibzibzib';if(modal.open){exerciseDraft=null;closeModal();}timerEnd=0;boot();window.scrollTo(0,0);}
if(standalone){window.addEventListener('hashchange',readRoute);readRoute();}else boot();
const draft=readDraft();if(draft)showModal('Есть несохранённый черновик',`<p>${draft.revision===revision?'Изменения не успели сохраниться. Можно восстановить их или оставить данные сервера.':'Данные сервера обновились после этого черновика. Скачай его для сверки; новые записи не будут заменены автоматически.'}</p><p class="notice" id="draft-recovery-error" role="alert"></p><div class="modal-actions"><button class="btn secondary" data-action="export-old-draft">Скачать черновик</button><button class="btn secondary" data-action="discard-draft">Оставить данные сервера</button>${draft.revision===revision?'<button class="btn" data-action="recover-draft">Восстановить</button>':''}</div>`);
setInterval(()=>{const next=iso(new Date());if(next!==TODAY){const old=TODAY;TODAY=next;if(selected===old)selected=next;render();}},60000);
})();
