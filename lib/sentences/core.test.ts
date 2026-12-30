import { test } from "node:test";
import assert from "node:assert/strict";
import { checkForm, checkOrder, chipsOf, shuffledChips } from "@/lib/conjugation/core";
import { loadVocabularySet } from "@/lib/vocabulary";
import {
  buildSentenceSession, isSentenceSessionFinished, parseSentenceAnswers, RULE_LABEL, restoreSentenceSession,
  sentenceProgress, sentencesToRetry, type Rule,
} from "./core";
import { loadSentenceDeck, sentenceDeckForTopic } from "./data";

const deck = loadSentenceDeck("quedamos")!;
const ids = deck.sentences.map(s => s.id);

// ─── Дані ─────────────────────────────────────────────────────────────────────

test("колода «¿Quedamos?» існує й підключена до теми", () => {
  assert.ok(deck && deck.sentences.length >= 40);
  assert.equal(sentenceDeckForTopic("quedamos")?.id, "quedamos");
  assert.equal(sentenceDeckForTopic("gustar"), null);
});

test("id унікальні, у кожного речення є переклад, запасні порядки — з тих самих слів", () => {
  assert.equal(new Set(ids).size, ids.length);
  for (const s of deck.sentences) {
    assert.ok(s.uk.trim() && s.es.trim(), s.id);
    for (const alt of s.alt ?? []) {
      assert.deepEqual(chipsOf(alt).map(c => c.toLowerCase()).sort(), chipsOf(s.es).map(c => c.toLowerCase()).sort(), `${s.id}: «${alt}»`);
      assert.ok(checkOrder(chipsOf(alt), s), `${s.id}: запасний порядок має зараховуватись`);
    }
    assert.ok(checkOrder(chipsOf(s.es), s), s.id);
    assert.ok(!checkOrder(shuffledChips(s), s), `${s.id}: слова вже в порядку`);
  }
});

test("усі 21 слово набору «¿Quedamos?» зустрічаються в реченнях, і лише слова з набору", () => {
  const set = loadVocabularySet("quedamos")!;
  const setWords = new Set(set.groups.flatMap(g => g.words.map(w => w.spanish)));
  const used = new Set(deck.sentences.flatMap(s => s.words ?? []));
  assert.deepEqual([...setWords].filter(w => !used.has(w)), [], "слова без жодного речення");
  assert.deepEqual([...used].filter(w => !setWords.has(w)), [], "посилання на слова, яких немає в наборі");
});

test("кожне правило уроку (el, por, a las, en, a, después de) тренується щонайменше в 4 реченнях", () => {
  for (const rule of Object.keys(RULE_LABEL) as Rule[]) {
    assert.ok(deck.sentences.filter(s => s.tags?.includes(rule)).length >= 4, rule);
  }
  for (const s of deck.sentences) for (const t of s.tags ?? []) assert.ok(t in RULE_LABEL, `${s.id}: невідоме правило ${t}`);
});

// ─── Колода «вибір слова» (porque, para, por) ─────────────────────────────────

const choice = loadSentenceDeck("porque-para-por")!;
const INFINITIVE = /(ar|er|ir)(me|te|se|nos|os)?$/;
/** Слово після пропуску (заперечення «no» не рахуємо: para no distraerme). */
const nextWord = (blank: string) => blank.split("___")[1].trim().split(/[\s,.?!—]+/).filter(w => w.toLowerCase() !== "no")[0].toLowerCase();

test("колода «porque, para, por» — вибір слова, підключена до своєї теми", () => {
  assert.equal(choice.kind, "choice");
  assert.equal(sentenceDeckForTopic("porque-para-por")?.id, "porque-para-por");
  assert.ok(choice.sentences.length >= 40);
  assert.equal(new Set(choice.sentences.map(s => s.id)).size, choice.sentences.length);
});

test("у кожному питанні один пропуск, правильний варіант серед options, а es — речення з відповіддю", () => {
  for (const s of choice.sentences) {
    assert.equal(s.blank!.split("___").length, 2, `${s.id}: має бути один пропуск`);
    assert.ok(s.options!.includes(s.answer!), `${s.id}: відповіді немає серед варіантів`);
    assert.equal(new Set(s.options).size, s.options!.length, `${s.id}: варіанти повторюються`);
    assert.equal(s.es, s.blank!.replace("___", s.answer!), `${s.id}: es не збігається з пропуском і відповіддю`);
    assert.ok(s.uk.trim() && s.note?.trim(), `${s.id}: немає перекладу чи пояснення`);
    for (const t of s.tags ?? []) assert.ok(choice.rules![t], `${s.id}: немає підпису правила ${t}`);
  }
});

test("правило відповідає питанню: para — перед інфінітивом, por/porque — ні; кожного слова достатньо", () => {
  const by = (tag: string) => choice.sentences.filter(s => s.tags?.includes(tag));
  for (const s of by("para")) {
    assert.equal(s.answer, "para", s.id);
    assert.match(nextWord(s.blank!), INFINITIVE, `${s.id}: після para має бути інфінітив`);
  }
  for (const s of by("porque")) assert.equal(s.answer, "porque", s.id);
  for (const s of by("por")) assert.equal(s.answer, "por", s.id);
  for (const s of by("tiempo")) assert.equal(s.answer, "por", s.id);
  for (const tag of ["para", "porque", "por"]) assert.ok(by(tag).length >= 8, `${tag}: замало питань`);
  // у «por» після пропуску ніколи не інфінітив (крім іменника placer)
  for (const s of by("por")) {
    const w = nextWord(s.blank!);
    assert.ok(!INFINITIVE.test(w) || w === "placer", `${s.id}: після por не має бути інфінітива (${w})`);
  }
});

test("варіанти не підказують відповідь: у кожного питання ≥ 2 варіанти, а відповіді розподілені", () => {
  assert.ok(choice.sentences.every(s => s.options!.length >= 2));
  const answers = new Set(choice.sentences.map(s => s.answer));
  for (const a of ["por", "para", "porque", "Por qué", "Porque"]) assert.ok(answers.has(a), a);
});

test("сесія й прогрес працюють і для колоди з вибором", () => {
  const s = buildSentenceSession(choice);
  assert.equal(s.ids.length, 10);
  assert.ok(s.ids.every(id => choice.sentences.some(x => x.id === id)));
  assert.deepEqual(parseSentenceAnswers([{ id: "c01", correct: true }], choice), [{ id: "c01", correct: true }]);
  assert.equal(parseSentenceAnswers([{ id: "s01", correct: true }], choice), null);
  assert.equal(sentenceProgress(new Set(["c01", "c02"]), choice).total, choice.sentences.length);
});

// ─── Сесія ────────────────────────────────────────────────────────────────────

test("сесія — 10 різних речень колоди", () => {
  const s = buildSentenceSession(deck);
  assert.equal(s.ids.length, 10);
  assert.equal(new Set(s.ids).size, 10);
  assert.ok(s.ids.every(id => ids.includes(id)));
  assert.deepEqual([s.round, s.index, s.results], [1, 0, []]);
});

test("спершу речення, на які ще не було правильної відповіді; щойно пройдені — пізніше", () => {
  const done = new Set(ids.filter(id => !["s03", "s07", "s12"].includes(id)));
  for (let i = 0; i < 20; i++) {
    const picked = buildSentenceSession(deck, { done }).ids;
    for (const id of ["s03", "s07", "s12"]) assert.ok(picked.includes(id), `${id} має потрапити в сесію`);
  }
  // з нуля — не повторює щойно пройдене, поки є інше
  const first = buildSentenceSession(deck).ids;
  const next = buildSentenceSession(deck, { avoid: new Set(first) }).ids;
  assert.ok(next.every(id => !first.includes(id)));
  // і навіть пройдені можуть потрапити, коли непройдених менше за 10
  assert.equal(buildSentenceSession(deck, { done: new Set(ids) }).ids.length, 10);
});

test("з помилкою з першого разу речення йдуть на повтор", () => {
  const s = { round: 1, ids: ["s01", "s02", "s03", "s04"], index: 4, results: [true, false, true, false] };
  assert.deepEqual(sentencesToRetry(s), ["s02", "s04"]);
  assert.equal(isSentenceSessionFinished(s), true);
  assert.equal(isSentenceSessionFinished({ ...s, index: 3, results: [true, false, true] }), false);
});

test("збережена сесія відновлюється, зіпсована чи застаріла — ні", () => {
  const s = buildSentenceSession(deck);
  assert.deepEqual(restoreSentenceSession(JSON.parse(JSON.stringify(s)), deck), s);
  const mid = { ...s, index: 2, results: [true, false] };
  assert.deepEqual(restoreSentenceSession(mid, deck), mid);
  assert.equal(restoreSentenceSession(null, deck), null);
  assert.equal(restoreSentenceSession({ ...s, ids: ["s01", "s99"] }, deck), null);
  assert.equal(restoreSentenceSession({ ...s, index: 99 }, deck), null);
  assert.equal(restoreSentenceSession({ ...s, index: 1, results: [] }, deck), null);
  assert.equal(restoreSentenceSession({ ...s, round: 0 }, deck), null);
});

// ─── Прогрес ──────────────────────────────────────────────────────────────────

test("прогрес — частка всіх речень, які хоч раз складено правильно", () => {
  const p0 = sentenceProgress(new Set(), deck);
  assert.deepEqual([p0.done, p0.total, p0.percent], [0, deck.sentences.length, 0]);
  const done = new Set(["s01", "s02", "s03"]);
  assert.equal(sentenceProgress(done, deck).done, 3);
  done.add("s01"); // те саме вдруге — множина не росте
  assert.equal(sentenceProgress(done, deck).done, 3);
  assert.equal(sentenceProgress(new Set(["s99", "сміття"]), deck).done, 0, "чужі id не рахуються");
  const all = new Set(ids);
  assert.equal(sentenceProgress(all, deck).percent, 100);
  all.delete("s42");
  assert.equal(sentenceProgress(all, deck).percent, 97); // 41 із 42 — ще не 98 і не 100
});

test("відповіді від клієнта: некоректні відхиляються", () => {
  const ok = { id: "s05", correct: false };
  assert.deepEqual(parseSentenceAnswers([ok], deck), [ok]);
  assert.equal(parseSentenceAnswers([], deck), null);
  assert.equal(parseSentenceAnswers("s05", deck), null);
  assert.equal(parseSentenceAnswers([{ id: "s99", correct: true }], deck), null);
  assert.equal(parseSentenceAnswers([{ id: "s05", correct: "yes" }], deck), null);
  assert.equal(parseSentenceAnswers([ok, null], deck), null);
  assert.equal(parseSentenceAnswers(Array(201).fill(ok), deck), null);
});

// ─── Колода «впиши форму» (encontrar, poder) ──────────────────────────────────

const fill = loadSentenceDeck("encontrar-poder")!;
const FORMS: Record<string, Record<string, string>> = {
  encontrar: { yo: "encuentro", tu: "encuentras", el: "encuentra", nosotros: "encontramos", vosotros: "encontráis", ellos: "encuentran" },
  poder: { yo: "puedo", tu: "puedes", el: "puede", nosotros: "podemos", vosotros: "podéis", ellos: "pueden" },
};

test("колода «encontrar і poder» — впиши форму, підключена до своєї теми", () => {
  assert.equal(fill.kind, "fill");
  assert.equal(sentenceDeckForTopic("encontrar-poder")?.id, "encontrar-poder");
  assert.equal(new Set(fill.sentences.map(s => s.id)).size, fill.sentences.length);
  assert.ok(fill.sentences.length >= 30);
});

test("у кожному питанні один пропуск, правильна форма відповідає дієслову й особі, es — повне речення", () => {
  for (const s of fill.sentences) {
    assert.equal(s.blank!.split("___").length, 2, `${s.id}: має бути один пропуск`);
    assert.equal(s.answer, FORMS[s.hint!]?.[s.person!], `${s.id}: ${s.hint} + ${s.person} → ${FORMS[s.hint!]?.[s.person!]}, а в даних ${s.answer}`);
    assert.equal(s.es, s.blank!.replace("___", s.answer!), `${s.id}: es не збігається з пропуском і відповіддю`);
    assert.ok(s.uk.trim() && s.note?.trim(), `${s.id}: немає перекладу чи пояснення`);
    assert.ok(s.tags?.includes(s.hint!), `${s.id}: правило має називати дієслово`);
    for (const t of s.tags ?? []) assert.ok(fill.rules![t], `${s.id}: немає підпису правила ${t}`);
  }
});

test("кожна пара «дієслово + особа» тренується щонайменше тричі, а підмет у реченні відповідає особі", () => {
  for (const verb of Object.keys(FORMS)) for (const person of Object.keys(FORMS[verb])) {
    const n = fill.sentences.filter(s => s.hint === verb && s.person === person).length;
    assert.ok(n >= 3, `${verb} ${person}: лише ${n}`);
  }
  // у реченні підмет відповідає особі (хоча б за займенником, коли він є)
  const subject: Record<string, RegExp> = { yo: /\byo\b/i, tu: /tú/i, nosotros: /nosotros/i, vosotros: /vosotros/i };
  for (const s of fill.sentences.filter(x => subject[x.person!])) assert.match(s.blank!, subject[s.person!], `${s.id}: підмет не відповідає особі ${s.person}`);
});

test("перевірка вписаного: наголос і регістр не важливі, літери — точно", () => {
  const pair = fill.sentences.find(s => s.answer === "encontráis")!;
  assert.ok(checkForm("encontrais", pair.answer!));
  assert.ok(checkForm("  ENCONTRÁIS ", pair.answer!));
  assert.ok(!checkForm("encuentráis", pair.answer!), "корінь не змінюється в vosotros");
  assert.ok(!checkForm("encontrar", pair.answer!));
  const puedo = fill.sentences.find(s => s.answer === "puedo")!;
  assert.ok(!checkForm("podo", puedo.answer!) && !checkForm("poedo", puedo.answer!));
});

test("сесія й прогрес працюють і для колоди «впиши форму»", () => {
  const s = buildSentenceSession(fill);
  assert.equal(s.ids.length, 10);
  assert.ok(s.ids.every(id => fill.sentences.some(x => x.id === id)));
  assert.deepEqual(parseSentenceAnswers([{ id: "f01", correct: true }], fill), [{ id: "f01", correct: true }]);
  assert.equal(parseSentenceAnswers([{ id: "c01", correct: true }], fill), null);
  assert.equal(sentenceProgress(new Set(["f01"]), fill).total, fill.sentences.length);
});

// ─── Колода «ser, estar, sentirse, tener, ponerse» ────────────────────────────

const emo = loadSentenceDeck("emociones-y-sentimientos")!;

test("колода емоцій — вибір дієслова, підключена до своєї теми", () => {
  assert.equal(emo.kind, "choice");
  assert.equal(sentenceDeckForTopic("emociones-y-sentimientos")?.id, "emociones-y-sentimientos");
  assert.equal(new Set(emo.sentences.map(s => s.id)).size, emo.sentences.length);
  assert.ok(emo.sentences.length >= 30);
});

test("емоції: один пропуск, відповідь серед варіантів, es = пропуск + відповідь, кожна конструкція тренується", () => {
  for (const s of emo.sentences) {
    assert.equal(s.blank!.split("___").length, 2, `${s.id}: має бути один пропуск`);
    assert.ok(s.options!.includes(s.answer!), `${s.id}: відповіді немає серед варіантів`);
    assert.equal(new Set(s.options).size, s.options!.length, `${s.id}: варіанти повторюються`);
    assert.equal(s.es, s.blank!.replace("___", s.answer!), `${s.id}: es не збігається з пропуском і відповіддю`);
    assert.ok(s.uk.trim() && s.note?.trim(), `${s.id}: немає перекладу чи пояснення`);
    for (const t of s.tags ?? []) assert.ok(emo.rules![t], `${s.id}: немає підпису правила ${t}`);
  }
  for (const tag of ["ser", "estar", "sentirse", "tener", "ponerse"]) {
    assert.ok(emo.sentences.filter(s => s.tags?.includes(tag)).length >= 5, `${tag}: замало питань`);
  }
});

test("емоції: відповідь відповідає конструкції (ser/estar — форми цих дієслів, зворотні — з займенником, tener — з miedo)", () => {
  const forms: Record<string, RegExp> = {
    ser: /^(soy|eres|es|somos|sois|son)$/, estar: /^(estoy|estás|está|estamos|estáis|están)$/,
    sentirse: /^(me siento|te sientes|se siente|nos sentimos|os sentís|se sienten)$/i,
    tener: /^(tengo|tienes|tiene|tenemos|tenéis|tienen)$/, ponerse: /^(me pongo|te pones|se pone|nos ponemos|os ponéis|se ponen)$/,
  };
  for (const s of emo.sentences) {
    const tag = s.tags![0];
    assert.match(s.answer!, forms[tag], `${s.id}: ${s.answer} не форма ${tag}`);
    if (tag === "tener") assert.match(s.blank!, /miedo/, `${s.id}: tener тренуємо на miedo`);
  }
});

test("емоції: у питаннях sentirse немає варіанта estar, а в питаннях estar — sentirse (інакше обидва можливі)", () => {
  for (const s of emo.sentences) {
    const tag = s.tags![0];
    const opts = s.options!.join("|");
    if (tag === "sentirse") assert.doesNotMatch(opts, /\b(estoy|estás|está|estamos|estáis|están)\b/, `${s.id}`);
    if (tag === "estar") assert.doesNotMatch(opts, /siento|sientes|siente|sentimos|sentís|sienten/, `${s.id}`);
  }
});

// ─── Колода «El carácter»: muy, bastante, un poco, demasiado ──────────────────

const car = loadSentenceDeck("el-caracter")!;

test("колода характеру — вибір, підключена до своєї теми", () => {
  assert.equal(car.kind, "choice");
  assert.equal(sentenceDeckForTopic("el-caracter")?.id, "el-caracter");
  assert.equal(new Set(car.sentences.map(s => s.id)).size, car.sentences.length);
  assert.ok(car.sentences.length >= 30);
});

test("характер: один пропуск, відповідь серед варіантів, es = пропуск + відповідь, кожне слово тренується", () => {
  for (const s of car.sentences) {
    assert.equal(s.blank!.split("___").length, 2, `${s.id}: має бути один пропуск`);
    assert.ok(s.options!.includes(s.answer!), `${s.id}: відповіді немає серед варіантів`);
    assert.equal(new Set(s.options).size, s.options!.length, `${s.id}: варіанти повторюються`);
    assert.equal(s.es, s.blank!.replace("___", s.answer!), `${s.id}: es не збігається з пропуском і відповіддю`);
    assert.ok(s.uk.trim() && s.note?.trim(), `${s.id}: немає перекладу чи пояснення`);
    for (const t of s.tags ?? []) assert.ok(car.rules![t], `${s.id}: немає підпису правила ${t}`);
  }
  for (const tag of ["muy", "bastante", "poco", "demasiado", "adj", "invariable"]) {
    assert.ok(car.sentences.filter(s => s.tags?.includes(tag)).length >= 4, `${tag}: замало питань`);
  }
});

test("характер: відповідь відповідає правилу, а muy і bastante не стоять разом (обидва можливі)", () => {
  const answerOf: Record<string, string> = { muy: "muy", bastante: "bastante", poco: "un poco", demasiado: "demasiado" };
  for (const s of car.sentences) {
    const tag = s.tags![0];
    if (answerOf[tag]) assert.equal(s.answer, answerOf[tag], `${s.id}: ${tag} має відповідь ${answerOf[tag]}`);
    if (tag === "adj") assert.doesNotMatch(s.answer!, /^(muy|bastante|un poco|demasiado)$/, `${s.id}`);
    if (tag === "invariable") assert.match(s.answer!, /^(muy|bastante)$/, `${s.id}`);
    const opts = s.options!;
    assert.ok(!(opts.includes("muy") && opts.includes("bastante")), `${s.id}: muy і bastante разом`);
  }
});

// ─── Колода «El tiempo (2)»: hace, hay, está ──────────────────────────────────

const tiempo = loadSentenceDeck("el-tiempo-2")!;

test("колода погоди — вибір, підключена до своєї теми", () => {
  assert.equal(tiempo.kind, "choice");
  assert.equal(sentenceDeckForTopic("el-tiempo-2")?.id, "el-tiempo-2");
  assert.equal(new Set(tiempo.sentences.map(s => s.id)).size, tiempo.sentences.length);
  assert.ok(tiempo.sentences.length >= 30);
});

test("погода: один пропуск, відповідь серед варіантів, es = пропуск + відповідь, кожне правило тренується", () => {
  for (const s of tiempo.sentences) {
    assert.equal(s.blank!.split("___").length, 2, `${s.id}: має бути один пропуск`);
    assert.ok(s.options!.includes(s.answer!), `${s.id}: відповіді немає серед варіантів`);
    assert.equal(new Set(s.options).size, s.options!.length, `${s.id}: варіанти повторюються`);
    assert.equal(s.es, s.blank!.replace("___", s.answer!), `${s.id}: es не збігається з пропуском і відповіддю`);
    assert.ok(s.uk.trim() && s.note?.trim(), `${s.id}: немає перекладу чи пояснення`);
    for (const t of s.tags ?? []) assert.ok(tiempo.rules![t], `${s.id}: немає підпису правила ${t}`);
  }
  for (const tag of ["hace", "hay", "esta", "ahora", "cero", "estacion", "ropa"]) {
    assert.ok(tiempo.sentences.filter(s => s.tags?.includes(tag)).length >= 2, `${tag}: замало питань`);
  }
});

test("погода: відповідь відповідає правилу; зараз/взагалі видно з підказки; hace і hay разом лише без неоднозначних слів", () => {
  for (const s of tiempo.sentences) {
    const tag = s.tags![0];
    if (tag === "hace") assert.match(s.answer!, /^hace$/i, s.id);
    if (tag === "hay") assert.match(s.answer!, /^hay$/i, s.id);
    if (tag === "cero") assert.match(s.answer!, /^(bajo|sobre)$/, s.id);
    if (tag === "ahora") {
      const now = /ahora|en este momento/i.test(s.blank!);
      assert.equal(/^está (lloviendo|nevando)$/.test(s.answer!), now, `${s.id}: «зараз» у питанні й відповідь estar + -ando не збігаються`);
    }
    // і hace viento, і hay viento правильні — тому viento з обома варіантами разом не питаємо
    const opts = s.options!.map(o => o.toLowerCase());
    if (/viento/.test(s.blank!)) assert.ok(!(opts.includes("hace") && opts.includes("hay")), `${s.id}: viento — обидва можливі`);
    // hay sol у розмові трапляється — тому sol питаємо лише без hay серед варіантів
    if (/\bsol\b/.test(s.blank!) && s.answer!.toLowerCase() === "hace") assert.ok(!opts.includes("hay"), `${s.id}: hay sol — спірно`);
  }
});

// ─── Колода «Comparar el clima»: más / menos / tan ───────────────────────────

const clima = loadSentenceDeck("comparar-el-clima")!;

test("колода порівнянь — вибір, підключена до своєї теми", () => {
  assert.equal(clima.kind, "choice");
  assert.equal(sentenceDeckForTopic("comparar-el-clima")?.id, "comparar-el-clima");
  assert.equal(new Set(clima.sentences.map(s => s.id)).size, clima.sentences.length);
  assert.ok(clima.sentences.length >= 30);
});

test("порівняння: один пропуск, відповідь серед варіантів, es = пропуск + відповідь, кожне правило тренується", () => {
  for (const s of clima.sentences) {
    assert.equal(s.blank!.split("___").length, 2, `${s.id}: має бути один пропуск`);
    assert.ok(s.options!.includes(s.answer!), `${s.id}: відповіді немає серед варіантів`);
    assert.equal(new Set(s.options).size, s.options!.length, `${s.id}: варіанти повторюються`);
    assert.equal(s.es, s.blank!.replace("___", s.answer!), `${s.id}: es не збігається з пропуском і відповіддю`);
    assert.ok(s.uk.trim() && s.note?.trim(), `${s.id}: немає перекладу чи пояснення`);
    for (const t of s.tags ?? []) assert.ok(clima.rules![t], `${s.id}: немає підпису правила ${t}`);
  }
  for (const tag of ["mas", "tan", "que", "sust", "gen"]) {
    assert.ok(clima.sentences.filter(s => s.tags?.includes(tag)).length >= 4, `${tag}: замало питань`);
  }
});

test("порівняння: tan — з como, más/menos — з que, перед іменником tan не відповідь", () => {
  for (const s of clima.sentences) {
    const a = s.answer!;
    if (a === "tan") assert.match(s.es, /\btan \S+ como\b/, `${s.id}: tan без como`);
    if (a === "como") assert.match(s.es, /\btan \S+ como\b/, `${s.id}: como без tan`);
    if (a === "más" || a === "menos") assert.match(s.es, /\b(más|menos) .*\bque\b/, `${s.id}: más/menos без que`);
    if (a === "que") assert.match(s.es, /\b(más|menos) \S+ que\b/, `${s.id}: que без más/menos`);
    if (s.tags![0] === "sust") assert.ok(["más", "menos"].includes(a), `${s.id}: з іменником лише más / menos`);
  }
});
