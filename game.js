"use strict";

const byId = id => document.getElementById(id); // stealing from jquery
const ageUp = byId("age-up");
const restart = byId("restart");
const timeline = byId("timeline");
const panel = byId("scenario");
const choices = byId("choices");
const title = byId("scenario-title");
const hint = byId("hint");

const seed = new URLSearchParams(location.search).get("seed");
let randomState;

function random() {
  if (seed === null) return Math.random();
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  return randomState / 2 ** 32;
}

function weightedIndex(items, weight) {
  let roll = random() * items.reduce((total, item) => total + item[weight], 0);
  for (const [index, item] of items.entries()) {
    roll -= item[weight];
    if (roll < 0) return index;
  }
  return items.length - 1;
}

function buildSchedule(pack, firstAge, lastAge) {
  const { mode, schedule, bias_category_cap: cap } = pack.scheduler;
  const scenarios = new Map(pack.scenarios.map(event => [event.id, event]));
  const byAge = new Map(schedule.map(turn => [turn.age, turn.scenario_id]));
  const totalYears = lastAge - firstAge + 1;
  if (mode !== "fixed_age_schedule" || !Number.isInteger(cap.max_consecutive) ||
      cap.max_consecutive < 0 || schedule.length !== totalYears ||
      byAge.size !== totalYears || scenarios.size !== totalYears ||
      pack.scenarios.length !== totalYears) {
    throw new Error("Scenarios file is malformed.");
  }

  const result = new Map();
  let consecutiveBias = 0;
  for (let age = firstAge; age <= lastAge; age++) {
    const id = byAge.get(age);
    const event = scenarios.get(id);
    if (!event || !(event.age_range.min <= age && age <= event.age_range.max)) {
      throw new Error(`Invalid scenario at age ${age}`);
    }
    consecutiveBias = event.category === "bias" ? consecutiveBias + 1 : 0;
    if (consecutiveBias > cap.max_consecutive) {
      throw new Error(`Too many consecutive bias scenes at age ${age}`);
    }
    result.set(age, event);
    scenarios.delete(id);
  }
  return result;
}

function addText(parent, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

function disclosure(parent, label) {
  const details = document.createElement("details");
  addText(details, "summary", label);
  parent.append(details);
  return details;
}

async function loadGame() {
  const response = await fetch("scenarios.json");
  if (!response.ok) throw new Error("Could not load scenarios.json");

  const pack = await response.json();
  const { min: firstAge, max: lastAge } = pack.scope.playable_ages;
  const { min, max } = pack.stat_rules;
  const schedule = buildSchedule(pack, firstAge, lastAge);
  const { intro, recovery, journal, ending } = pack.ui_content;

  let age;
  let stats;

  function updateStats() {
    for (const [key, value] of Object.entries(stats)) {
      byId(key).value = value;
      byId(`${key}-value`).textContent = `${value}/${max}`;
    }
  }

  function addOutcome(heading, outcome, record, reflection) {
    const entry = document.createElement("li");
    entry.className = "entry";
    entry.tabIndex = -1;
    addText(entry, "h2", `Age ${age}: ${heading}`).className = "eyebrow";
    if (record.prompt) addText(entry, "p", record.prompt);
    const choice = addText(entry, "p", "> ");
    addText(choice, "strong", record.choiceText);
    addText(entry, "p", outcome.text);

    const deltas = {};
    const changes = [];
    const reasons = [];
    for (const [key, change] of Object.entries(outcome.stat_changes)) {
      const next = Math.min(max, Math.max(min, stats[key] + change));
      deltas[key] = next - stats[key];
      stats[key] = next;
      if (deltas[key]) {
        const sign = deltas[key] > 0 ? "+" : "";
        changes.push(`${pack.stats[key].label} ${sign}${deltas[key]}`);
        const reason = outcome.effect_reasons[key];
        if (reason) reasons.push(`${pack.stats[key].label}: ${reason}`);
      }
    }
    addText(entry, "p", changes.join("\n") || "No stat changes.").className = "stat-changes";
    entry.dataset.turn = JSON.stringify({ age, ...record, deltas });

    if (reasons.length) {
      const details = disclosure(entry, journal.effect_reasons_label);
      for (const reason of reasons) addText(details, "p", reason);
    }
    if (reflection) {
      addText(disclosure(entry, journal.reflection_label), "p", reflection);
    }

    timeline.append(entry);
    updateStats();
    return entry;
  }

  function showChoices(heading, prompt, options, onChoice) {
    byId("scenario-setting").textContent = `Age ${age}`;
    title.textContent = heading;
    byId("scenario-description").textContent = prompt;
    choices.replaceChildren();
    for (const option of options) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "choice";
      addText(button, "span", "> ").setAttribute("aria-hidden", "true");
      addText(button, "span", option.text);
      button.addEventListener("click", () => {
        if (button.parentNode !== choices) return;
        choices.replaceChildren();
        onChoice(option);
      });
      choices.append(button);
    }
    panel.hidden = false;
  }

  function offerRecovery() {
    showChoices(recovery.title + (Math.floor(age / 2) - 2).toString(), recovery.prompt, pack.recovery_actions, action => {
      const entry = addOutcome(recovery.title + (Math.floor(age / 2) - 2).toString(), action.outcome, {
        eventId: "recovery", choiceId: action.id, choiceText: action.text, outcomeIndex: 0
      });
      finishYear(entry);
    });
  }

  function finishYear(entry) {
    panel.hidden = true;
    ageUp.disabled = age === lastAge;
    if (age === lastAge) showEnding();
    else entry.focus();
  }

  function showEnding() {
    const entry = document.createElement("li");
    entry.className = "entry ending";
    entry.tabIndex = -1;
    addText(entry, "h2", ending.title);
    addText(entry, "p", ending.text);
    timeline.append(entry);
    restart.textContent = ending.restart_label;
    entry.focus();
  }

  function playYear() {
    if (ageUp.disabled) return;
    age += 1;
    ageUp.disabled = true;
    ageUp.textContent = "+ Age up";
    byId("age").textContent = age;

    const event = schedule.get(age);
    const question = byId("scenario-question");

    question.hidden = false;
    showChoices(event.title, event.prompt, event.choices, choice => {
      question.hidden = true;
      const outcomeIndex = weightedIndex(choice.outcomes, "probability");
      const entry = addOutcome(event.title, choice.outcomes[outcomeIndex], {
        eventId: event.id, choiceId: choice.id, outcomeIndex,
        prompt: event.prompt, choiceText: choice.text
      }, event.learning_point);
      if ((age - firstAge) % 2 === 0) {
        offerRecovery();
        entry.focus();
      } else {
        finishYear(entry);
      }
    });
    title.focus();
  }

  function startOver() {
    age = firstAge - 1;
    stats = Object.fromEntries(Object.entries(pack.stats).map(([key, stat]) => [key, stat.initial]));
    const initialSeed = Number(seed) >>> 0;
    randomState = initialSeed;
    byId("character-name").textContent = pack.names[Math.floor(random() * pack.names.length)];
    randomState = initialSeed;
    const entry = document.createElement("li");
    entry.className = "entry intro";
    addText(entry, "h2", intro.title);
    for (const paragraph of intro.paragraphs) addText(entry, "p", paragraph);
    for (const { label, definition } of Object.values(pack.stats)) {
      addText(disclosure(entry, label), "p", definition);
    }
    timeline.replaceChildren(entry);
    choices.replaceChildren();
    panel.hidden = true;
    hint.textContent = "";
    byId("age").textContent = firstAge;
    ageUp.textContent = intro.start_label;
    restart.textContent = "Start over";
    ageUp.disabled = false;
    updateStats();
  }

  ageUp.addEventListener("click", playYear);
  restart.addEventListener("click", () => {
    if (age >= firstAge && !window.confirm("Start over and clear this journal?")) return;
    startOver();
    ageUp.focus();
  });
  restart.disabled = false;
  startOver();
}

loadGame().catch(error => {
  console.error(error);
  hint.textContent = location.protocol === "file:"
    ? "You are viewing this locally instead of using a web server."
    : "Could not find the scenarios file. Contact me if you keep having issues.";
});
