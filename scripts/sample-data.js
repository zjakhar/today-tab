// Sample data shared by the README screenshots and the Web Store screenshots and demo.

import { savedState, at, NOW, TODAY } from "../e2e/fixtures.js";

const event = (id, title, from, to) => ({
  id,
  title,
  allDay: false,
  start: at(from).getTime(),
  end: at(to).getTime(),
  link: null,
});

export const SAMPLE = {
  ...savedState({
    tasks: [
      { text: "Finish the Q4 report draft", done: true, priority: 1, category: "planning" },
      { text: "Review Sam's pull request", priority: 2, category: "learning" },
      { text: "30-minute run", category: "fitness" },
      { text: "Book dentist appointment", priority: 3, category: "health" },
      { text: "Reply to landlord", category: "social" },
    ],
    completedDays: ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"],
    game: { xp: 520, byCategory: { fitness: 180, learning: 140, planning: 90, social: 60, health: 50 }, tasksDone: 34, bossesDefeated: 1, loot: ["round-glasses"], bankedDate: "2026-12-11" },
    hero: {
      name: "Rowan",
      classId: "scholar",
      look: { skin: "#d19f7a", hair: "curly", hairColor: "#2b2220" },
      titles: ["first-step", "steady-hand", "giant-slayer"],
      activeTitle: "steady-hand",
      equipped: { face: "round-glasses" },
    },
    projects: [
      { id: "portfolio", name: "Launch my portfolio site", category: "learning", bossType: "wyrm", createdOn: "2026-12-01",
        steps: [{ text: "Pick a domain", done: true }, { text: "Write the about page", priority: 2, done: true },
          { text: "Design the project cards", priority: 1 }, { text: "Deploy to Netlify", priority: 3 }] },
      { id: "garage", name: "Clear out the garage", category: "health", bossType: "behemoth", createdOn: "2026-12-02", touchedOn: "2026-12-08",
        steps: [{ text: "Sort boxes", priority: 2 }, "Donate old bikes", { text: "Sweep and reorganize", priority: 3 }] },
    ],
    trophies: [{ name: "File taxes", bossType: "golem", defeatedOn: "2026-12-05", hp: 75 }],
  }),
  todayTabCalendar: {
    outlook: {
      connected: true,
      date: TODAY,
      fetchedAt: NOW.getTime(),
      events: [event("o1", "Team standup", "08:45", "09:15"), event("o2", "Lunch with Priya", "12:30", "13:30")],
    },
    google: {
      connected: true,
      date: TODAY,
      fetchedAt: NOW.getTime(),
      events: [
        event("g1", "Gym class", "17:30", "18:30"),
        { id: "g2", title: "Mom's birthday", allDay: true, start: TODAY, end: "2026-12-13", link: null },
      ],
    },
  },
};
