import { test } from "node:test";
import assert from "node:assert/strict";
import {
  answerKey, answersOf, buildSession, checkForm, checkOrder, chipsOf, insertIndex, isFinished, itemsToRetry, moveWord, newSession,
  normalizeForm, parseAnswers, PERSONS, progressOf, restoreSession, shuffledChips,
  type Item, type ItemResult,
} from "./core";
import { loadConjugation } from "./data";

const verbs = loadConjugation();
const byInf = Object.fromEntries(verbs.map(v => [v.infinitive, v]));
const tokensOf = (s: string) => s.split(/[^\p{L}]+/u).filter(Boolean);

// ─── Вписана форма ────────────────────────────────────────────────────────────

test("наголоси, ñ і регістр не важливі", () => {
  assert.ok(checkForm("salis", "salís"));
  assert.ok(checkForm("  Sueno ", "sueño"));
  assert.ok(checkForm("DUERMES", "duermes"));
});

test("літери важливі: сусідня форма — помилка, одруківка теж", () => {
  assert.ok(!checkForm("hablo", "habla"));
  assert.ok(!checkForm("duermo", "dormo"));
  assert.ok(!checkForm("habla", "hablaa"));
  assert.ok(!checkForm("", "habla"));
  assert.equal(normalizeForm("  Ü  ñ"), "u n");
});

test("зворотна форма пишеться з займенником: «me siento», а не «siento»", () => {
  assert.ok(checkForm("me siento", "me siento"));
  assert.ok(checkForm("  Me   Siento ", "me siento"), "зайві пробіли й регістр не важливі");
  assert.ok(checkForm("os sentis", "os sentís"));
  assert.ok(!checkForm("siento", "me siento"));
  assert.ok(!checkForm("me sientes", "me siento"));
  assert.ok(!checkForm("nos pongo", "nos ponemos"));
});

// ─── Речення ──────────────────────────────────────────────────────────────────

test("слова речення — без розділових знаків і великої літери на початку", () => {
  assert.deepEqual(chipsOf("¿Qué hace usted por la noche?"), ["qué", "hace", "usted", "por", "la", "noche"]);
  assert.deepEqual(chipsOf("Nosotros vivimos en Kiev."), ["nosotros", "vivimos", "en", "Kiev"]);
});

test("зараховується основний порядок слів і кожен із запасних", () => {
  const s = byInf.trabajar.sentences.el; // Él trabaja por la mañana. | Por la mañana él trabaja.
  assert.ok(checkOrder(["él", "trabaja", "por", "la", "mañana"], s));
  assert.ok(checkOrder(["por", "la", "mañana", "él", "trabaja"], s));
  assert.ok(!checkOrder(["trabaja", "él", "por", "la", "mañana"], s));
  assert.ok(!checkOrder(["él", "trabaja", "por", "la"], s));
});

test("слова для складання перемішані й не лежать у правильному порядку", () => {
  for (const v of verbs) for (const p of PERSONS) {
    const s = v.sentences[p];
    const chips = shuffledChips(s);
    assert.deepEqual([...chips].sort(), [...chipsOf(s.es)].sort(), `${v.infinitive} ${p}`);
    assert.ok(!checkOrder(chips, s), `${v.infinitive} ${p}: слова вже в порядку`);
  }
});

// ─── Сесія ────────────────────────────────────────────────────────────────────

test("сесія — 10 різних дієслів із усіх 42, особа з шести", () => {
  const items = buildSession(verbs);
  assert.equal(items.length, 10);
  assert.equal(new Set(items.map(i => i.verb)).size, 10);
  assert.ok(items.every(i => byInf[i.verb] && PERSONS.includes(i.person)));
});

test("щойно пройдені дієслова не повторюються, поки є інші", () => {
  const first = buildSession(verbs).map(i => i.verb);
  const next = buildSession(verbs, { avoid: new Set(first) });
  assert.ok(next.every(i => !first.includes(i.verb)));
  // але якщо інших не вистачає — беруться й вони
  const nearlyAll = verbs.slice(0, 35).map(v => v.infinitive);
  const last = buildSession(verbs, { avoid: new Set(nearlyAll) });
  assert.equal(last.length, 10);
  assert.ok(verbs.slice(35).every(v => last.some(i => i.verb === v.infinitive)));
});

test("з помилкою в формі чи реченні пара йде на повтор", () => {
  const items: Item[] = [
    { verb: "hablar", person: "yo" }, { verb: "comer", person: "tu" },
    { verb: "vivir", person: "el" }, { verb: "hacer", person: "ellos" },
  ];
  const results: ItemResult[] = [
    { form: true, order: true }, { form: false, order: true }, { form: true, order: false }, { form: false, order: false },
  ];
  assert.deepEqual(itemsToRetry(items, results).map(i => i.verb), ["comer", "vivir", "hacer"]);
});

// ─── Дані ─────────────────────────────────────────────────────────────────────

test("42 дієслова: 22 правильних і 20 неправильних, без повторів", () => {
  assert.equal(verbs.length, 42);
  assert.equal(new Set(verbs.map(v => v.infinitive)).size, 42);
  assert.equal(verbs.filter(v => v.group === "regular").length, 22);
  assert.equal(verbs.filter(v => v.group === "irregular").length, 20);
});

test("правильні дієслова відмінюються за таблицею закінчень", () => {
  const END = { ar: ["o", "as", "a", "amos", "áis", "an"], er: ["o", "es", "e", "emos", "éis", "en"], ir: ["o", "es", "e", "imos", "ís", "en"] };
  for (const v of verbs.filter(v => v.group === "regular")) {
    const ending = END[v.infinitive.slice(-2) as keyof typeof END];
    assert.equal(v.kind, v.infinitive.slice(-2), v.infinitive);
    PERSONS.forEach((p, i) => assert.equal(v.forms[p], v.infinitive.slice(0, -2) + ending[i], `${v.infinitive} ${p}`));
  }
});

test("неправильні форми — як у підручнику", () => {
  const expect: Record<string, string> = {
    hacer: "hago haces hace hacemos hacéis hacen", salir: "salgo sales sale salimos salís salen",
    ver: "veo ves ve vemos veis ven", saber: "sé sabes sabe sabemos sabéis saben",
    conocer: "conozco conoces conoce conocemos conocéis conocen", jugar: "juego juegas juega jugamos jugáis juegan",
    dormir: "duermo duermes duerme dormimos dormís duermen", volver: "vuelvo vuelves vuelve volvemos volvéis vuelven",
    querer: "quiero quieres quiere queremos queréis quieren", pedir: "pido pides pide pedimos pedís piden",
    perder: "pierdo pierdes pierde perdemos perdéis pierden", probar: "pruebo pruebas prueba probamos probáis prueban",
    soñar: "sueño sueñas sueña soñamos soñáis sueñan", decir: "digo dices dice decimos decís dicen",
    ir: "voy vas va vamos vais van", ser: "soy eres es somos sois son",
    estar: "estoy estás está estamos estáis están", tener: "tengo tienes tiene tenemos tenéis tienen",
    // зворотні: форма пишеться разом із займенником
    sentirse: "me siento|te sientes|se siente|nos sentimos|os sentís|se sienten",
    ponerse: "me pongo|te pones|se pone|nos ponemos|os ponéis|se ponen",
  };
  for (const [inf, forms] of Object.entries(expect)) {
    const sep = forms.includes("|") ? "|" : " ";
    assert.equal(PERSONS.map(p => byInf[inf].forms[p]).join(sep), forms, inf);
  }
  // зворотні дієслова позначені, а решта — ні
  assert.deepEqual(verbs.filter(v => v.reflexive).map(v => v.infinitive), ["sentirse", "ponerse"]);
  assert.equal(verbs.filter(v => v.group === "irregular").length, Object.keys(expect).length);
});

test("у кожному з 252 речень є своя форма дієслова (зворотна — разом із займенником), переклад, а запасні порядки — з тих самих слів", () => {
  for (const v of verbs) for (const p of PERSONS) {
    const s = v.sentences[p];
    assert.ok(s.uk.trim(), `${v.infinitive} ${p}: немає перекладу`);
    for (const variant of [s.es, ...(s.alt ?? [])]) {
      // форма може бути з двох слів (me siento): шукаємо її як послідовність слів
      assert.ok(` ${tokensOf(variant).join(" ")} `.includes(` ${v.forms[p]} `), `${v.infinitive} ${p}: у «${variant}» немає ${v.forms[p]}`);
      assert.deepEqual(chipsOf(variant).map(c => c.toLowerCase()).sort(), chipsOf(s.es).map(c => c.toLowerCase()).sort());
    }
  }
});

// ─── Збережена сесія ──────────────────────────────────────────────────────────

test("збережена сесія відновлюється, якщо відповідає даним", () => {
  const s = newSession(verbs);
  assert.deepEqual(restoreSession(JSON.parse(JSON.stringify(s)), verbs), s);
  assert.equal(isFinished(s), false);
  assert.equal(isFinished({ ...s, index: s.items.length, results: s.items.map(() => ({ form: true, order: true })) }), true);
  const mid = { ...s, index: 2, results: [{ form: true, order: false }, { form: false, order: false }] };
  assert.deepEqual(restoreSession(mid, verbs), mid);
});

test("зіпсована чи застаріла сесія не відновлюється", () => {
  const s = newSession(verbs);
  assert.equal(restoreSession(null, verbs), null);
  assert.equal(restoreSession({ ...s, items: [{ verb: "volar", person: "yo" }] }, verbs), null);
  assert.equal(restoreSession({ ...s, items: [{ verb: "hablar", person: "usted" }] }, verbs), null);
  assert.equal(restoreSession({ ...s, index: 99 }, verbs), null);
  assert.equal(restoreSession({ ...s, index: 1, results: [] }, verbs), null); // результатів менше, ніж пройдено
  assert.equal(restoreSession({ ...s, round: 0 }, verbs), null);
});

// ─── Перетягування слів ───────────────────────────────────────────────────────

test("слово вставляється перед першим, що правіше в рядку, чи нижче", () => {
  // два рядки по два слова: ряд 1 (top 0..40), ряд 2 (top 50..90)
  const rects = [
    { left: 0, top: 0, right: 100, bottom: 40 }, { left: 110, top: 0, right: 210, bottom: 40 },
    { left: 0, top: 50, right: 100, bottom: 90 }, { left: 110, top: 50, right: 210, bottom: 90 },
  ];
  assert.equal(insertIndex({ x: 10, y: 20 }, rects), 0);    // лівіше центра першого
  assert.equal(insertIndex({ x: 150, y: 20 }, rects), 1);   // між першим і лівою половиною другого
  assert.equal(insertIndex({ x: 200, y: 20 }, rects), 2);   // правіше всіх у першому рядку → початок другого
  assert.equal(insertIndex({ x: 70, y: 70 }, rects), 3);    // у другому рядку, правіше центра першого слова
  assert.equal(insertIndex({ x: 300, y: 70 }, rects), 4);   // у кінець
  assert.equal(insertIndex({ x: 5, y: 45 }, rects), 2);     // між рядками — перед наступним рядком
  assert.equal(insertIndex({ x: 5, y: 5 }, []), 0);         // порожнє речення
});

test("слово переставляється, додається чи забирається", () => {
  assert.deepEqual(moveWord([2, 0, 1], 0, 0), [0, 2, 1]);     // перетягли на початок
  assert.deepEqual(moveWord([2, 0, 1], 2, 2), [0, 1, 2]);     // в кінець (серед решти двох слів)
  assert.deepEqual(moveWord([2, 0], 3, 1), [2, 3, 0]);        // нове слово з низу всередину
  assert.deepEqual(moveWord([2, 0, 1], 0, null), [2, 1]);     // забрали назад вниз
  assert.deepEqual(moveWord([2], 5, 99), [2, 5]);             // індекс за межами → в кінець
});

// ─── Прогрес ──────────────────────────────────────────────────────────────────

const everyKey = () => verbs.flatMap(v => PERSONS.flatMap(p => [answerKey(v.infinitive, p, "form"), answerKey(v.infinitive, p, "order")]));

test("усього можливих відповідей 504: 42 дієслова × 6 осіб × форма й речення", () => {
  const p = progressOf(new Set(), verbs);
  assert.deepEqual([p.done, p.total, p.percent, p.perStep], [0, 504, 0, 252]);
  assert.equal(everyKey().length, 504);
});

test("прогрес — частка правильних відповідей від усіх можливих; повтор того самого не додається", () => {
  const done = new Set([
    answerKey("hablar", "yo", "form"), answerKey("hablar", "yo", "order"), answerKey("ir", "ellos", "form"),
  ]);
  const p = progressOf(done, verbs);
  assert.deepEqual([p.done, p.forms, p.sentences, p.percent], [3, 2, 1, 0]);
  // та сама відповідь вдруге — множина не росте
  done.add(answerKey("hablar", "yo", "form"));
  assert.equal(progressOf(done, verbs).done, 3);
  // 100% — лише коли справді все; 503 із 504 — ще 99%
  const all = new Set(everyKey());
  assert.equal(progressOf(all, verbs).percent, 100);
  all.delete(answerKey("tener", "ellos", "order"));
  assert.deepEqual([progressOf(all, verbs).done, progressOf(all, verbs).percent], [503, 99]);
});

test("ключі неіснуючих дієслів у прогрес не потрапляють", () => {
  const p = progressOf(new Set([answerKey("volar", "yo", "form"), "сміття"]), verbs);
  assert.equal(p.done, 0);
});

test("сесія бере особи, на які ще не відповідали правильно", () => {
  // усе пройдено, крім двох пар: hablar-tú (обидві відповіді) і ir-yo (лише речення)
  const done = new Set(everyKey());
  done.delete(answerKey("hablar", "tu", "form")); done.delete(answerKey("hablar", "tu", "order"));
  done.delete(answerKey("ir", "yo", "order"));
  for (let i = 0; i < 20; i++) {
    const items = buildSession(verbs, { done });
    assert.ok(items.some(it => it.verb === "hablar" && it.person === "tu"), "hablar-tú має потрапити в сесію");
    assert.ok(items.some(it => it.verb === "ir" && it.person === "yo"), "ir-yo має потрапити в сесію");
  }
  // і навіть якщо ці дієслова щойно проходили
  const again = buildSession(verbs, { done, avoid: new Set(["hablar", "ir"]) });
  assert.ok(again.some(it => it.verb === "hablar" && it.person === "tu"));
});

test("з нуля сесія не повторює щойно пройдені дієслова, поки є інші", () => {
  const first = buildSession(verbs).map(i => i.verb);
  const next = buildSession(verbs, { done: new Set(), avoid: new Set(first) });
  assert.ok(next.every(i => !first.includes(i.verb)));
});

test("обидві відповіді пари записуються разом із тим, правильні вони чи ні", () => {
  assert.deepEqual(answersOf({ verb: "ir", person: "el" }, { form: true, order: false }), [
    { verb: "ir", person: "el", step: "form", correct: true },
    { verb: "ir", person: "el", step: "order", correct: false },
  ]);
});

test("відповіді від клієнта: некоректні відхиляються", () => {
  const ok = { verb: "ir", person: "el", step: "form", correct: true };
  assert.deepEqual(parseAnswers([ok], verbs), [ok]);
  assert.equal(parseAnswers([], verbs), null);
  assert.equal(parseAnswers("ir", verbs), null);
  assert.equal(parseAnswers([{ ...ok, verb: "volar" }], verbs), null);
  assert.equal(parseAnswers([{ ...ok, person: "usted" }], verbs), null);
  assert.equal(parseAnswers([{ ...ok, step: "audio" }], verbs), null);
  assert.equal(parseAnswers([{ ...ok, correct: "yes" }], verbs), null);
  assert.equal(parseAnswers([ok, null], verbs), null);
  assert.equal(parseAnswers(Array(201).fill(ok), verbs), null);
});
