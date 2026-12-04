"use strict";

const catalog = document.getElementById("catalog");
const statusMessage = document.getElementById("status");

function addText(parent, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

async function showScenarios() {
  const response = await fetch("scenarios.json");
  if (!response.ok) throw new Error("Could not load scenarios.json");
  const { scenarios, scheduler, stats } = await response.json();
  const ages = new Map(scheduler.schedule.map(turn => [turn.scenario_id, turn.age]));

  for (const scenario of scenarios) {
    const section = document.createElement("section");
    section.className = "scenario";
    const age = ages.get(scenario.id);
    addText(section, "h2", `Age ${age}: ${scenario.title}`);
    addText(section, "p", scenario.prompt);

    for (const choice of scenario.choices) {
      const heading = addText(section, "h3", "> ");
      addText(heading, "strong", choice.text);
      const outcomes = document.createElement("ul");
      for (const outcome of choice.outcomes) {
        const item = addText(outcomes, "li", outcome.text);
        const changes = Object.entries(outcome.stat_changes)
          .filter(([, change]) => change !== 0)
          .map(([key, change]) => `${stats[key].label} ${change > 0 ? "+" : ""}${change}`);
        addText(item, "p", changes.join("\n") || "No stat changes.").className = "stat-changes";
      }
      section.append(outcomes);
    }
    catalog.append(section);
  }
  statusMessage.textContent = "";
}

showScenarios().catch(() => {
  statusMessage.textContent = location.protocol === "file:"
    ? "You are viewing this locally instead of using a web server."
    : "Could not find the scenarios file. Contact me if you keep having issues.";
});
