'use strict';
let banks;
const search = window.bankSearch;
const $ = (id) => document.getElementById(id);
const pageSize = 9;
const state = { query:'',section:'',kind:'',page:0, quiz:false, savedOnly:false, selected:null };
let course;
let matches = [];
let visible = [];
let mistakesOnly = false;
let picks = new Set();
let feedback = '';
let revealed = false;
const storageKey = 'buaa-course-bank-bookmarks-v1';
const saved = new Set(readSaved(storageKey));
const mistakeKey = 'buaa-course-bank-mistakes-v1';
const mistakes = new Set(readSaved(mistakeKey));
const repo = 'https://github.com/Mars-yang0/BUAA-OnlineCourses_Answers';

function readSaved(key) {
  try {
    const entries = JSON.parse(localStorage.getItem(key));
    return Array.isArray(entries) ? entries : [];
  } catch { return []; }
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, action, className = 'button') {
  const node = element('button', text, className);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function highlight(node, text, excerpt = false) {
  search.highlight(node, text, state.query, {excerpt});
}

function scopedItems() {
  return (course.id === 'all' ? banks.flatMap((bank) => bank.items) : course.items)
    .filter((item) => (!state.section || item.section === state.section) &&
      (!state.kind || state.kind === item.kind) &&
      (!state.savedOnly || saved.has(item.id)) &&
      (!mistakesOnly || mistakes.has(item.id)));
}

function recordAnswer(item, choice) {
  const correct = isCorrect(item, choice);
  if (!correct && choice.size) {
    mistakes.add(item.id);
    writeSaved(mistakeKey, mistakes);
  }
  return correct;
}

function writeSaved(key, values) {
  try { localStorage.setItem(key, JSON.stringify([...values])); }
  catch { notify('浏览器存储不可用，本次记录仅保留到页面关闭。'); }
}

function isCorrect(item, choice) {
  const keys = answerKeys(item);
  return keys.length > 0 && keys.length === choice.size && keys.every((key) => choice.has(key));
}

function shareUrl(item) {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('course', item.bank.id);
  url.searchParams.set('question', item.id);
  return url;
}

let toastTimer;
function notify(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3600);
}

async function copy(text, message) {
  if (!navigator.clipboard?.writeText) {
    window.prompt('复制以下内容', text);
    return;
  }
  try { await navigator.clipboard.writeText(text); notify(message); }
  catch { window.prompt('复制以下内容', text); }
}

function fullAnswer(item) {
  if (item.answerText && item.answerText !== item.answer) return `${item.answer} · ${item.answerText}`;
  const labels = item.optionImages ? [] : answerKeys(item).map((key) => item.options?.[key]).filter(Boolean);
  return labels.length && item.kind !== '判断题' ? `${item.answer} · ${labels.join('；')}` : item.answer;
}

function canPractice(item) { return Boolean(item.question && answerKeys(item).length); }
function setOptions(target, label, items) {
  target.replaceChildren(new Option(label,''));
  for (const item of new Set(items)) target.add(new Option(item,item));
}

function renderCourseButtons() {
  $('courses').replaceChildren(...[allCourses, ...banks].map((bank) => {
    const node = button('', () => chooseCourse(bank), 'course-button');
    node.setAttribute('aria-current', bank === course);
    node.append(element('span', bank.name),element('span', bank.items.length));
    node.dataset.course = bank.id;
    return node;
  }));
}

function chooseCourse(bank, selection, keepFocus = true) {
  course = bank;
  Object.assign(state,{section:'',kind:'',page:0,selected:null,quiz:false});
  $('course-title').textContent = bank.name;
  $('course-description').textContent = bank.description;
  $('source').href = bank.source;
  setOptions($('section'),'全部章节',bank.items.map((item) => item.section));
  setOptions($('kind'),'全部题型',bank.items.map((item) => item.kind));
  $('section').parentElement.hidden = bank.id === 'all';
  $('kind').parentElement.hidden = !bank.items.some(canPractice);
  $('quiz').parentElement.hidden = !bank.items.some(canPractice);
  const focusedCourse = document.activeElement?.dataset.course;
  renderCourseButtons();
  updateResults(selection);
  if (focusedCourse && keepFocus) $('courses').querySelector('[aria-current=true]')?.focus();
}

function select(item) {
  state.selected = item;
  picks = new Set();
  feedback = '';
  revealed = false;
}

function updateResults(requestedId) {
  visible = search.find(scopedItems(), state.query);
  if (state.quiz) visible = visible.filter(({item}) => canPractice(item));
  matches = visible.map(({item}) => item);
  if (requestedId && matches.some((item) => item.id === requestedId)) {
    const index = matches.findIndex((item) => item.id === requestedId);
    state.page = Math.floor(index/pageSize);
    select(matches[index]);
  } else {
    state.page = 0;
    select(matches[0] || null);
  }
  render();
}

function metadata(item) {
  return `${item.section} · 第 ${item.number} 题`;
}

function render() {
  $('matches').textContent = `共 ${matches.length} 条`;
  $('saved-count').textContent = String(course.items.filter((item) => saved.has(item.id)).length);
  $('mistake-count').textContent = String(mistakes.size);
  $('mistake-filter').setAttribute('aria-pressed', mistakesOnly);
  $('clear-search').hidden = !state.query;
  $('reset').hidden = !(state.query || state.section || state.kind || state.savedOnly || mistakesOnly);
  $('launch-practice').disabled = !course.items.some(canPractice);
  $('bookmark-filter').setAttribute('aria-pressed', state.savedOnly);
  $('quiz').setAttribute('aria-pressed', state.quiz);
  $('quick').setAttribute('aria-pressed', !state.quiz);
  $('random').disabled = !matches.length;
  const pages = Math.ceil(matches.length/pageSize);
  $('pagination').hidden = pages <= 1;
  $('page').textContent = `${state.page+1} / ${pages}`;
  $('prev').disabled = state.page === 0;
  $('next').disabled = state.page >= pages-1;
  const start = state.page*pageSize;
  const rows = visible.slice(start,start+pageSize).map(({item, snippet, approximate}, rowIndex) => {
    const node = button('', () => {
      select(item);
      render();
      showDetail();
    },'result-row');
    node.setAttribute('aria-current', item === state.selected);
    node.dataset.row = rowIndex;
    const summary = element('span',undefined,'row-text');
    highlight(summary,item.question || item.answer);
    node.append(element('span', (course.id === 'all' ? item.bank.name+' · ' : '') + metadata(item), 'row-meta'),summary);
    if (approximate) node.append(element('span','近似匹配','row-match'));
    if (snippet && (!state.quiz || !['答案','简析'].includes(snippet.label))) {
      const context = element('span',undefined,'row-match');
      context.append(snippet.label+' · ');
      const content = element('span');
      highlight(content,snippet.text,true);
      context.append(content);
      node.append(context);
    }
    if (!state.quiz && item.question) {
      const answer = element('span',undefined,'row-answer');
      highlight(answer,'答案 '+fullAnswer(item));
      node.append(answer);
    }
    return node;
  });
  $('results').replaceChildren(...(rows.length ? rows : [
    element('p',mistakesOnly?'当前范围没有匹配的错题。':state.savedOnly?'当前筛选下没有收藏条目。':'没有找到匹配条目，请缩短关键词或重置筛选。','empty')
  ]));
  renderDetail();
}

function answerKeys(item) {
  if (item.kind === '判断题') {
    if (/^(正确|√|对|true)$/iu.test(item.answer)) return ['正确'];
    if (/^(错误|×|错|false)$/iu.test(item.answer)) return ['错误'];
    return [];
  }
  return [...new Set(item.answer.toUpperCase().match(/[A-H]/g) || [])];
}

function toggleBookmark(item) {
  if (saved.has(item.id)) saved.delete(item.id);
  else saved.add(item.id);
  writeSaved(storageKey,saved);
  if (state.savedOnly && !saved.has(item.id)) updateResults();
  else render();
}

function chooseKey(item, current, key) {
  if (item.kind !== '多选题') return new Set([key]);
  const next = new Set(current);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

function renderOptions(target,item,interactive,selectedKeys,locked,onPick) {
  const choices = item.kind === '判断题' && interactive ?
    [['正确',''],['错误','']] : Object.entries(item.options || {});
  if (choices.length) {
    const options = element('div',undefined,'options');
    for (const [key,label] of choices) {
      const option = interactive ? button('', () => onPick(key),'option') : element('div',undefined,'option');
      option.append(element('span',key,'option-key'));
      const imagePath = item.optionImages?.[key];
      if (imagePath) {
        const image = element('img', undefined, 'option-figure');
        image.src = imagePath;
        image.alt = `选项 ${key} 的图示`;
        option.append(image);
      } else if (label) {
        const text = element('span');
        highlight(text,label);
        option.append(text);
      }
      if (interactive) {
        option.dataset.choice = key;
        option.setAttribute('aria-pressed',selectedKeys.has(key));
        option.disabled = locked;
      }
      options.append(option);
    }
    target.append(options);
  }
}

function focusOptionKey(target, key) {
  if (key) [...target.querySelectorAll('[data-choice]')].find((node) => node.dataset.choice === key)?.focus();
}

function renderDetail(focusOption) {
  const target = $('detail');
  target.replaceChildren();
  const item = state.selected;
  if (!item) { target.append(element('p','选择一条结果查看详情。','empty')); return; }
  const headers = element('div',undefined,'detail-header');
  const badges = element('div');
  badges.append(element('span',metadata(item),'badge'),element('span',item.kind,'badge'));
  const favorite = button(saved.has(item.id)?'★ 已收藏':'☆ 收藏',() => {
    toggleBookmark(item);
    $('detail-bookmark')?.focus();
  });
  favorite.id = 'detail-bookmark';
  favorite.setAttribute('aria-pressed',saved.has(item.id));
  headers.append(badges,favorite);
  const title = element('h3');
  highlight(title,item.heading);
  target.append(headers,title);
  renderOptions(target,item,state.quiz,picks,revealed,(key) => {
    picks = chooseKey(item,picks,key);
    renderDetail(key);
  });
  if (state.quiz && !revealed) {
    const actions = element('div',undefined,'detail-actions');
    const check = button('核对答案', () => {
      const keys = answerKeys(item);
      const correct = recordAnswer(item,picks);
      $('mistake-count').textContent = String(mistakes.size);
      feedback = keys.length ? (correct ? '回答正确' : '回答有误，参考答案见下方') : '';
      revealed = true;
      renderDetail();
      $('feedback')?.focus();
    }, 'button primary');
    check.disabled = !picks.size;
    actions.append(check,button('直接查看答案',() => {
      revealed = true;
      renderDetail();
      $('answer')?.focus();
    }));
    target.append(actions);
  }
  if (!state.quiz || revealed) {
    if (feedback) {
      const status = element('p',feedback,'feedback');
      status.id = 'feedback';
      status.tabIndex = -1;
      status.setAttribute('role','status');
      target.append(status);
    }
    const answer = element('div',undefined,'answer');
    answer.id = 'answer';
    answer.tabIndex = -1;
    const value = element('span');
    const answerValue = fullAnswer(item);
    highlight(value,answerValue);
    answer.append(element('strong','答案'),value);
    target.append(answer);
    if (item.note) {
      const note = element('details',undefined,'note');
      const content = element('p');
      highlight(content,item.note);
      note.open = true;
      note.append(element('summary','简析'),content);
      target.append(note);
    }
  }
  const source = element('a','原始资料 ↗','detail-source');
  source.href = item.bank.source;
  source.target = '_blank';
  source.rel = 'noopener';
  source.title = item.bank.file;
  const tools = element('div',undefined,'detail-tools');
  tools.append(source,button('复制链接',() => copy(shareUrl(item).href,'题目链接已复制。'),'text-button'));
  tools.append(button('复制题干',() => copy(item.heading,'题干已复制。'),'text-button'));
  if (!state.quiz || revealed) {
    tools.append(button('复制答案',() => copy(fullAnswer(item),'答案已复制。'),'text-button'));
    tools.append(button('复制整题',() => copy([item.heading,...Object.entries(item.options || {}).map(([key,value]) => `${key}. ${value}`),
      '答案 '+fullAnswer(item),item.note].filter(Boolean).join('\n'),'题目已复制。'),'text-button'));
  }
  const report = element('a','反馈题目','detail-source');
  report.target = '_blank';
  report.rel = 'noopener';
  report.href = repo+'/issues/new?'+new URLSearchParams({
    title:`题目反馈 · ${item.bank.name} · ${metadata(item)}`,
    body:[shareUrl(item).href,item.heading,(!state.quiz || revealed)?'当前答案 '+fullAnswer(item):'', '', '建议更正及依据'].filter(Boolean).join('\n')
  });
  tools.append(report);
  if (mistakes.has(item.id)) tools.append(button('移出错题本',() => {
    mistakes.delete(item.id);
    writeSaved(mistakeKey,mistakes);
    if (mistakesOnly) updateResults();
    else render();
    notify('已移出错题本。');
  },'text-button'));
  target.append(tools);
  focusOptionKey(target, focusOption);
}

function showDetail() {
  $('detail').focus({preventScroll:true});
  if (window.matchMedia('(max-width: 590px)').matches) $('detail').scrollIntoView({block:'start'});
}

function movePage(delta) {
  state.page += delta;
  select(matches[state.page*pageSize]);
  render();
}

$('search-form').addEventListener('submit',(event) => {
  event.preventDefault();
  if (state.selected) showDetail();
});
$('clear-search').addEventListener('click',() => clearQuery());
function clearQuery() {
  state.query = $('query').value = '';
  updateResults();
  $('query').focus();
}
$('reset').addEventListener('click',() => {
  state.section = $('section').value = '';
  state.kind = $('kind').value = '';
  state.savedOnly = mistakesOnly = false;
  clearQuery();
});
$('mistake-filter').addEventListener('click',() => {
  mistakesOnly = !mistakesOnly;
  if (mistakesOnly) {
    state.query = $('query').value = '';
    state.savedOnly = false;
    chooseCourse(allCourses);
  } else updateResults();
});

$('query').addEventListener('input',(event) => {
  if (event.isComposing) return;
  state.query = event.target.value;
  updateResults();
});
$('query').addEventListener('compositionend',(event) => {
  state.query = event.target.value;
  updateResults();
});
$('section').addEventListener('change',(event) => {
  state.section = event.target.value;
  updateResults();
});
$('kind').addEventListener('change',(event) => {
  state.kind = event.target.value;
  updateResults();
});
$('bookmark-filter').addEventListener('click',() => {
  state.savedOnly = !state.savedOnly;
  updateResults();
});
for (const [id, quiz] of [['quick',false],['quiz',true]]) {
  $(id).addEventListener('click',() => {
    if (state.quiz === quiz) return;
    state.quiz = quiz;
    updateResults(state.selected?.id);
  });
}
$('random').addEventListener('click',() => {
  const pool = matches.length > 1 ? matches.filter((item) => item !== state.selected) : matches;
  const item = pool[Math.floor(Math.random()*pool.length)];
  if (!item) return;
  state.page = Math.floor(matches.indexOf(item)/pageSize);
  select(item);
  render();
  showDetail();
});
$('prev').addEventListener('click',() => movePage(-1));
$('next').addEventListener('click',() => movePage(1));
document.addEventListener('keydown',(event) => {
  if (event.key === '/' && !$('practice-dialog').open && $('practice-run').hidden && !event.altKey && !event.metaKey && !event.ctrlKey &&
      !event.target.closest('input,textarea,select,[contenteditable]')) {
    event.preventDefault();
    $('query').focus();
  }
});
let allCourses;
function loadBank(id) {
  return new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = `./data/${id}.js`;
    script.onload = () => window.questionBanks[id] ? resolve(window.questionBanks[id]) : reject(new Error(id));
    script.onerror = () => reject(new Error(id));
    document.head.append(script);
  });
}

function keyboardResults(event) {
  if (event.isComposing || !['ArrowUp','ArrowDown'].includes(event.key) || !matches.length) return;
  const row = document.activeElement?.dataset.row;
  if (event.target !== $('query') && row === undefined) return;
  event.preventDefault();
  const first = state.page*pageSize;
  const index = row === undefined ? first : Math.min(matches.length-1,Math.max(0,first+Number(row)+(event.key==='ArrowDown'?1:-1)));
  state.page = Math.floor(index/pageSize);
  select(matches[index]);
  render();
  $('results').querySelector(`[data-row="${index%pageSize}"]`)?.focus();
}
document.addEventListener('keydown',keyboardResults);
$('query').addEventListener('keydown',(event) => {
  if (event.key === 'Escape' && !event.isComposing && state.query) clearQuery();
});
$('detail').addEventListener('keydown',(event) => {
  if (event.key === 'Escape') $('results').querySelector('[aria-current=true]')?.focus();
});

Promise.resolve().then(() => {
  window.questionBanks = {};
  return Promise.all(window.courseCatalog.map(loadBank));
}).then((loaded) => {
  banks = loaded;
  for (const bank of banks) {
    for (const item of bank.items) {
      item.bank = bank;
      item.heading = item.question || `第 ${item.number} 题 · 答案速查`;
      item.index = search.index(item);
    }
  }
  allCourses = {id:'all',name:'全部课程',description:'在各门课程中同时检索题目与答案',source:repo,items:banks.flatMap((bank) => bank.items)};
  $('course-total').textContent = banks.length;
  $('item-total').textContent = allCourses.items.length.toLocaleString('zh-CN');
  const params = new URLSearchParams(location.search);
  const requestedId = params.get('question');
  const bank = banks.find((item) => item.id === params.get('course'))
    || banks.find((item) => item.items.some((question) => question.id === requestedId)) || banks[0];
  chooseCourse(bank,requestedId,false);
  window.initPractice({
    $,element,button,renderOptions,chooseKey,focusOptionKey,fullAnswer,canPractice,recordAnswer,
    render,notify,mistakes,
    getLists: () => ({matches,course})
  });
}).catch((error) => {
  $('course-title').textContent = '题库加载失败';
  $('results').textContent = '请检查题库文件是否完整，或刷新页面重试。';
  console.error(error);
});
