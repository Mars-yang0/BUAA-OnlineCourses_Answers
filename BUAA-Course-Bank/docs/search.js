'use strict';
window.bankSearch = (() => {
  const ignored = /[\p{P}\p{Z}\s]/gu;
  const normalize = (value) => String(value ?? '').normalize('NFKC').toLowerCase().replace(ignored, '');
  const digits = '零一二三四五六七八九';
  const numberPattern = '[0-9零〇一二两三四五六七八九十百]+';

  function number(value) {
    if (!value) return null;
    if (/^\d+$/.test(value)) return Number(value);
    let total = 0;
    let pending = 0;
    for (const character of value.replaceAll('〇', '零').replaceAll('两', '二')) {
      if (character === '百' || character === '十') {
        total += (pending || 1) * (character === '百' ? 100 : 10);
        pending = 0;
      } else pending = digits.indexOf(character);
    }
    return total + pending;
  }

  function chapter(section) {
    if (/^导论/.test(section)) return 0;
    const value = section.match(new RegExp('^第\\s*('+numberPattern+')\\s*[章讲]'))?.[1] || section.match(/^(\d+)\./)?.[1];
    return number(value);
  }

  function index(item) {
    const fields = [
      [item.heading, 14, '题干'], ...((item.aliases || []).map((value) => [value, 9, '题干别名'])),
      [item.section, 7, '章节'], ...Object.values(item.options || {}).map((value) => [value, 6, '选项']),
      [item.answerText, 5, '答案'], [item.answer, 5, '答案'], [item.note, 3, '简析']
    ].filter(([text]) => text).map(([text, weight, label]) => ({text, weight, label, key:normalize(text)}));
    return {fields, chapter:chapter(item.section)};
  }

  function parse(query) {
    const value = query.normalize('NFKC');
    const chapterPattern = new RegExp('第\\s*('+numberPattern+')\\s*[章讲]', 'u');
    const questionPattern = new RegExp('(?:第\\s*)?('+numberPattern+')\\s*题', 'u');
    const sectionNumber = number(value.match(chapterPattern)?.[1]);
    const questionNumber = number(value.match(questionPattern)?.[1]);
    const words = value.replace(chapterPattern,' ').replace(questionPattern,' ').trim().split(/\s+/u)
      .map(normalize).filter(Boolean);
    return {words, sectionNumber, questionNumber};
  }

  function similar(key, word) {
    // Match one typo inside a short window. A gap of two characters also
    // matches common shortened Chinese phrases without changing exact ranking.
    const length = word.length;
    if (length === 3) return key.slice(0,-1).includes(word.slice(0,2)) || key.slice(1).includes(word.slice(1));
    for (let i = 0; i <= key.length - length + 1; i++) {
      let j = 0;
      while (j < length && word[j] === key[i+j]) j++;
      if (j >= length-1) return true;
      const rest = word.slice(j+1);
      if (key.startsWith(rest, i+j+1) || key.startsWith(rest, i+j)) return true;
      if (key.startsWith(word.slice(j), i+j+1) ||
          (length >= 5 && j > 0 && key.startsWith(word.slice(j), i+j+2))) return true;
    }
    return false;
  }

  function find(items, query) {
    const {words, sectionNumber, questionNumber} = parse(query);
    const matches = [];
    for (const item of items) {
      if (sectionNumber !== null && item.index.chapter !== sectionNumber) continue;
      if (questionNumber !== null && item.number !== questionNumber) continue;
      let score = 0;
      let snippet;
      let approximate = false;
      let accepted = true;
      for (const word of words) {
        const exact = item.index.fields.find((field) => field.key.includes(word));
        if (exact) {
          score += exact.weight;
          if (exact.label !== '题干') snippet ||= exact;
        } else if ((word.length >= 4 || /^\p{Script=Han}{3}$/u.test(word)) && item.index.fields.some((field) =>
          field.label !== '答案' && field.label !== '简析' && similar(field.key, word)
        )) {
          score += 1;
          approximate = true;
        } else {
          accepted = false;
          break;
        }
      }
      if (accepted) matches.push({item, score, snippet, approximate});
    }
    matches.sort((a,b) => Number(a.approximate)-Number(b.approximate) || b.score-a.score);
    let approximateCount = 0;
    return matches.filter((row) => !row.approximate || ++approximateCount <= 20);
  }

  function highlight(node, text, query, {excerpt = false} = {}) {
    const {words} = parse(query);
    if (!words.length) { node.textContent = text; return; }
    let key = '';
    const positions = [];
    for (let offset = 0; offset < text.length;) {
      const original = String.fromCodePoint(text.codePointAt(offset));
      const part = normalize(original);
      key += part;
      for (let i = 0; i < part.length; i++) positions.push([offset, offset+original.length]);
      offset += original.length;
    }
    const ranges = [];
    for (const word of words) {
      let hit = key.indexOf(word);
      while (hit !== -1) {
        ranges.push([positions[hit][0], positions[hit+word.length-1][1]]);
        hit = key.indexOf(word,hit+word.length);
      }
    }
    if (!ranges.length) { node.textContent = text; return; }
    ranges.sort((a,b) => a[0]-b[0]);
    const merged = [];
    for (const range of ranges) {
      const previous = merged.at(-1);
      if (previous && previous[1] >= range[0]) previous[1] = Math.max(previous[1],range[1]);
      else merged.push(range);
    }
    let cursor = excerpt ? Math.max(0,merged[0][0]-14) : 0;
    const end = excerpt ? Math.min(text.length,Math.max(cursor+75,merged[0][1])) : text.length;
    if (cursor) node.append('…');
    for (const [start, finish] of merged) {
      if (start >= end) break;
      const mark = document.createElement('mark');
      mark.textContent = text.slice(start,Math.min(finish,end));
      node.append(text.slice(cursor,start),mark);
      cursor = finish;
    }
    node.append(text.slice(cursor,end));
    if (end < text.length) node.append('…');
  }

  return {index,find,highlight};
})();
