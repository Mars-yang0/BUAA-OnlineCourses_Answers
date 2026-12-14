'use strict';
window.initPractice = function initPractice(deps) {
  const { $,element,button,renderOptions,chooseKey,focusOptionKey,fullAnswer,canPractice,
    recordAnswer,render,notify,mistakes,getLists } = deps;
  const dialog = $('practice-dialog');
  const form = $('practice-setup');
  const panel = $('practice-run');
  const countInput = $('practice-count');
  const poolInput = $('practice-pool');
  let session;
  let timer;

  function pool() {
    const {matches,course} = getLists();
    if (poolInput.value === 'mistakes') {
      return course.items.filter((item) => mistakes.has(item.id) && canPractice(item));
    }
    return (poolInput.value === 'course' ? course.items : matches).filter(canPractice);
  }

  function updateSetup() {
    const available = pool().length;
    const max = Math.min(available,100);
    countInput.max = String(max || 1);
    countInput.value = String(Math.min(Number(countInput.value)||10,max || 1));
    $('practice-available').textContent = available ? `可抽取 ${available} 道题` : '这个范围暂时没有可练习的题目。';
    $('practice-start').disabled = !available;
  }

  function sample(items, count) {
    const shuffled = [...items];
    for (let index = 0; index < count; index++) {
      const swap = index + Math.floor(Math.random()*(shuffled.length-index));
      [shuffled[swap],shuffled[index]] = [shuffled[index],shuffled[swap]];
    }
    return shuffled.slice(0,count);
  }

  function showWorkspace() {
    clearInterval(timer);
    session = null;
    panel.hidden = true;
    panel.replaceChildren();
    $('workspace').hidden = false;
    render();
    $('launch-practice').focus();
  }

  function finish(timedOut = false) {
    if (session.finished) return;
    clearInterval(timer);
    session.finished = true;
    session.results = session.items.map((item) => {
      const choices = session.answers.get(item.id) || new Set();
      return {item, choices, correct:recordAnswer(item,choices)};
    });
    const correct = session.results.filter((row) => row.correct).length;
    const answered = session.results.filter((row) => row.choices.size).length;
    const title = focusableHeading('h2',timedOut ? '时间到，已交卷' : '练习结果');
    const score = element('p',`答对 ${correct} / ${session.items.length} · 已答 ${answered} 题 · 未答 ${session.items.length-answered} 题`,'practice-score');
    const list = element('ol',undefined,'practice-review');
    for (const {item,choices,correct:passed} of session.results) {
      const row = element('li');
      const details = element('details');
      details.append(element('summary',`${passed?'正确':choices.size?'错误':'未答'} · ${item.heading}`));
      renderOptions(details,item,false,new Set(),false,()=>{});
      details.append(element('p',`你的作答 ${[...choices].join('、') || '未作答'}`,'subtle'));
      details.append(element('p','参考答案 '+fullAnswer(item),'answer'));
      if (item.note) details.append(element('p',item.note,'note'));
      row.append(details);
      list.append(row);
    }
    panel.replaceChildren(title,score,list,button('返回题库',showWorkspace,'button primary'));
    title.focus();
  }

  function focusableHeading(tag,text) {
    const heading = element(tag,text);
    heading.tabIndex = -1;
    return heading;
  }

  function tick() {
    if (!session || session.finished || !session.deadline) return;
    const remaining = Math.max(0,Math.ceil((session.deadline-Date.now())/1000));
    if (!remaining) { finish(true); return; }
    const display = $('practice-clock');
    if (display) display.textContent = `${Math.floor(remaining/60)}:${String(remaining%60).padStart(2,'0')}`;
  }

  function renderRun({focusQuestion = false, focusKey} = {}) {
    const item = session.items[session.index];
    const choices = session.answers.get(item.id) || new Set();
    const bar = element('div',undefined,'dialog-heading');
    const title = element('h2','组卷练习');
    const clock = element('span',session.deadline?'':'不限时','practice-clock');
    clock.id = 'practice-clock';
    clock.setAttribute('aria-label','剩余时间');
    bar.append(title,clock);
    const numbers = element('div',undefined,'practice-grid');
    for (const [index, question] of session.items.entries()) {
      const marked = Boolean(session.answers.get(question.id)?.size);
      const link = button(String(index+1),() => {
        session.index = index;
        renderRun({focusQuestion:true});
      });
      link.classList.toggle('was-answered',marked);
      link.setAttribute('aria-label',`第 ${index+1} 题${marked?'，已答':'，未答'}`);
      link.setAttribute('aria-current',index===session.index);
      numbers.append(link);
    }
    const heading = focusableHeading('h3',item.heading);
    const info = element('p',`${item.bank.name} · ${item.section} · ${item.kind}`,'subtle');
    panel.replaceChildren(bar,element('p',`已答 ${session.answers.size} / ${session.items.length} 题`,'practice-score'),numbers,info,heading);
    renderOptions(panel,item,true,choices,false,(key) => {
      const next = chooseKey(item,choices,key);
      if (next.size) session.answers.set(item.id,next);
      else session.answers.delete(item.id);
      renderRun({focusKey:key});
    });
    const controls = element('div',undefined,'practice-controls');
    for (const [label,delta] of [['上一题',-1],['下一题',1]]) {
      const control = button(label,() => {
        session.index += delta;
        renderRun({focusQuestion:true});
      });
      control.disabled = !session.items[session.index+delta];
      controls.append(control);
    }
    controls.append(button('交卷',() => {
      if (session.answers.size === session.items.length || window.confirm('还有题目未答，确定交卷？')) finish();
    },'button primary'));
    controls.append(button('退出练习',() => {
      if (window.confirm('结束本次练习？当前作答将丢弃。')) showWorkspace();
    },'text-button'));
    panel.append(controls);
    tick();
    if (session.finished) return;
    if (focusQuestion) heading.focus();
    else focusOptionKey(panel,focusKey);
  }

  $('launch-practice').addEventListener('click',() => {
    $('practice-scope').textContent = getLists().course.name+' · 随机抽题，交卷后统一核对';
    poolInput.value = 'filtered';
    countInput.value = '10';
    updateSetup();
    dialog.showModal();
  });
  poolInput.addEventListener('change',updateSetup);
  form.addEventListener('submit',(event) => {
    if (event.submitter?.value !== 'start') return;
    event.preventDefault();
    const available = pool();
    const count = Number(countInput.value);
    if (!count || count > available.length || count > 100) {
      notify('请输入有效的抽题数量。');
      return;
    }
    const minutes = Number($('practice-time').value);
    session = {
      items:sample(available,count), answers:new Map(), index:0, finished:false,
      deadline:minutes ? Date.now()+minutes*60000 : null
    };
    dialog.close();
    $('workspace').hidden = true;
    panel.hidden = false;
    renderRun({focusQuestion:true});
    if (minutes) timer = setInterval(tick,1000);
  });
};
