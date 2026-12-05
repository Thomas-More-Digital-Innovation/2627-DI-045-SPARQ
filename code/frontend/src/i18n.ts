import { create } from "zustand";
import { persist } from "zustand/middleware";

// All UI text, per language. English is the reference: every other language must have
// exactly the same keys (TypeScript checks this).
// To add a language: add its texts here, add it to LANGUAGES, and to LANGUAGES in
// backend/app/config.py (with a voice).
// Before login the choice is kept in this browser; once logged in, the user's
// setting (stored in the database) applies.
const en = {
  login: {
    title: "Spar, plan, think it through.",
    subtitle: "Your personal assistant to think out loud with.",
    email: "Email address",
    password: "Password",
    submit: "Log in",
    busy: "One moment…",
    wrong: "Wrong email or password",
    tooMany: "Too many attempts, try again in 15 minutes",
    failed: "Logging in failed",
    unreachable: "Sparq can't be reached. Is the backend running?",
  },
  header: { home: "Sparq, home", logout: "Log out", language: "Language", settings: "Settings", agents: "Agents" },
  settings: {
    title: "Settings",
    subtitle: "How Sparq knows you, and which language you talk in.",
    firstName: "First name",
    lastName: "Last name",
    email: "Email address",
    language: "Language",
    languageHint: "Sparq listens and speaks in this language from the next conversation.",
    save: "Save",
    saving: "Saving…",
    saved: "Saved",
    failed: "Saving failed. Please try again.",
    back: "Back to the conversation",
  },
  agents: {
    title: "Agents",
    intro: "Who you talk to. Your agents are yours alone; admins can share theirs with chosen users.",
    sharedWith: "Shared with {count}",
    sharedBy: "Shared by {name}",
    sharedWithYou: "Shared with you.",
    shareTitle: "Who may talk to {name}?",
    searchUsers: "Search users",
    everyone: "Everyone",
    noUsers: "No users found.",
    saveSharing: "Save ({count} selected)",
    search: "Search agents",
    noResults: "No agents found.",
    share: "Share with users",
    new: "New agent",
    editTitle: "Edit agent",
    empty: "No agents yet.",
    photo: "Photo",
    photoHint: "Click the circle to choose a photo (JPEG, PNG or WebP).",
    removePhoto: "Remove photo",
    badPhoto: "That file could not be read as an image.",
    name: "Name",
    namePlaceholder: "e.g. Mila",
    role: "Role (optional)",
    rolePlaceholder: "e.g. Career coach",
    prompt: "System prompt",
    promptPlaceholder: "Who is this agent, what does it help with, and how does it talk? E.g. You are a calm career coach who asks one sharp question at a time…",
    promptHint: "Sparq adds that replies are spoken and short, and which language to speak.",
    save: "Save",
    saving: "Saving…",
    cancel: "Cancel",
    edit: "Edit",
    delete: "Delete",
    confirmDelete: "Delete {name}?",
    yes: "Yes, delete",
    no: "Keep",
    invalid: "Check the fields: a name, a system prompt, and a photo of at most 1 MB.",
    failed: "Something went wrong. Please try again.",
    loadFailed: "Could not load the agents.",
  },
  manage: {
    nav: "Manage",
    title: "Manage",
    users: "Users",
    usersIntro: "Who can use Sparq, and in which language Sparq talks with them.",
    search: "Search by name or email",
    noResults: "No users found.",
    delete: "Delete",
    confirmDelete: "Delete {name}?",
    yes: "Yes, delete",
    no: "Keep",
    email: "Email address",
    language: "Language",
    admin: "Admin",
    you: "you",
    newUser: "New user",
    firstName: "First name",
    lastName: "Last name",
    password: "Password (at least 12 characters)",
    makeAdmin: "Can manage (admin)",
    create: "Create user",
    creating: "Creating…",
    cancel: "Cancel",
    exists: "A user with this email already exists.",
    invalid: "Check the fields: a valid email address and a password of at least 12 characters.",
    failed: "Something went wrong. Please try again.",
    loadFailed: "Could not load the users.",
  },
  notFound: { title: "This page doesn't exist", body: "Let's go back to the conversation.", back: "Back to Sparq" },
  talk: {
    greeting: ["Good night", "Good morning", "Good afternoon", "Good evening"],
    listening: "{name} is listening. What would you like to talk about?",
    choose: "Who would you like to talk to?",
    sayIt: "Just say it out loud once the conversation is running.",
    noAgents: "There is no one to talk to yet.",
    noAgentsBody: "Create an agent: give it a name, a photo and a system prompt.",
    createAgent: "Create an agent",
    thinking: "{name} is thinking",
    lookedUp: "Looked up",
    lookingUp: "Looking up",
    actions: { get_current_time: "date and time" } as Record<string, string>,
    start: "Start conversation",
    end: "End conversation",
    micOn: "Turn microphone on",
    micOff: "Mute microphone",
    dropped: "The connection dropped.",
    noConnect: "Couldn't start the conversation. Please try again in a moment.",
    status: {
      connecting: "Connecting…",
      micOff: "Microphone is off",
      idle: "Listening…",
      user: "I hear you",
      thinking: "Thinking…",
      bot: "{name} is speaking",
    },
  },
};

type Texts = typeof en;

const nl: Texts = {
  login: {
    title: "Sparren, plannen, overleggen.",
    subtitle: "Je persoonlijke assistent om hardop mee te denken.",
    email: "E-mailadres",
    password: "Wachtwoord",
    submit: "Inloggen",
    busy: "Even geduld…",
    wrong: "Onjuist e-mailadres of wachtwoord",
    tooMany: "Te veel pogingen, probeer het over een kwartier opnieuw",
    failed: "Inloggen mislukt",
    unreachable: "Sparq is niet bereikbaar. Draait de backend?",
  },
  header: { home: "Sparq, home", logout: "Uitloggen", language: "Taal", settings: "Instellingen", agents: "Agents" },
  settings: {
    title: "Instellingen",
    subtitle: "Hoe Sparq je kent, en in welke taal je praat.",
    firstName: "Voornaam",
    lastName: "Achternaam",
    email: "E-mailadres",
    language: "Taal",
    languageHint: "Sparq luistert en praat in deze taal vanaf het volgende gesprek.",
    save: "Opslaan",
    saving: "Opslaan…",
    saved: "Opgeslagen",
    failed: "Opslaan mislukt. Probeer het nog eens.",
    back: "Terug naar het gesprek",
  },
  agents: {
    title: "Agents",
    intro: "Met wie je praat. Je agents zijn alleen van jou; admins kunnen die van hen delen met gekozen gebruikers.",
    sharedWith: "Gedeeld met {count}",
    sharedBy: "Gedeeld door {name}",
    sharedWithYou: "Met jou gedeeld.",
    shareTitle: "Wie mag met {name} praten?",
    searchUsers: "Zoek gebruikers",
    everyone: "Iedereen",
    noUsers: "Geen gebruikers gevonden.",
    saveSharing: "Opslaan ({count} gekozen)",
    search: "Zoek agents",
    noResults: "Geen agents gevonden.",
    share: "Delen met gebruikers",
    new: "Nieuwe agent",
    editTitle: "Agent bewerken",
    empty: "Nog geen agents.",
    photo: "Foto",
    photoHint: "Klik op de cirkel om een foto te kiezen (JPEG, PNG of WebP).",
    removePhoto: "Foto verwijderen",
    badPhoto: "Dit bestand kon niet als afbeelding gelezen worden.",
    name: "Naam",
    namePlaceholder: "bijv. Mila",
    role: "Functie (optioneel)",
    rolePlaceholder: "bijv. Loopbaancoach",
    prompt: "Systeemprompt",
    promptPlaceholder: "Wie is deze agent, waar helpt hij mee en hoe praat hij? Bijv. Je bent een rustige loopbaancoach die steeds één scherpe vraag stelt…",
    promptHint: "Sparq voegt zelf toe dat antwoorden gesproken en kort zijn, en in welke taal.",
    save: "Opslaan",
    saving: "Opslaan…",
    cancel: "Annuleren",
    edit: "Bewerken",
    delete: "Verwijderen",
    confirmDelete: "{name} verwijderen?",
    yes: "Ja, verwijderen",
    no: "Behouden",
    invalid: "Controleer de velden: een naam, een systeemprompt en een foto van maximaal 1 MB.",
    failed: "Er ging iets mis. Probeer het nog eens.",
    loadFailed: "Kon de agents niet laden.",
  },
  manage: {
    nav: "Beheren",
    title: "Beheren",
    users: "Gebruikers",
    usersIntro: "Wie Sparq mag gebruiken, en in welke taal Sparq met hen praat.",
    search: "Zoek op naam of e-mailadres",
    noResults: "Geen gebruikers gevonden.",
    delete: "Verwijderen",
    confirmDelete: "{name} verwijderen?",
    yes: "Ja, verwijderen",
    no: "Behouden",
    email: "E-mailadres",
    language: "Taal",
    admin: "Admin",
    you: "jij",
    newUser: "Nieuwe gebruiker",
    firstName: "Voornaam",
    lastName: "Achternaam",
    password: "Wachtwoord (minstens 12 tekens)",
    makeAdmin: "Mag beheren (admin)",
    create: "Gebruiker aanmaken",
    creating: "Aanmaken…",
    cancel: "Annuleren",
    exists: "Er bestaat al een gebruiker met dit e-mailadres.",
    invalid: "Controleer de velden: een geldig e-mailadres en een wachtwoord van minstens 12 tekens.",
    failed: "Er ging iets mis. Probeer het nog eens.",
    loadFailed: "Kon de gebruikers niet laden.",
  },
  notFound: { title: "Deze pagina bestaat niet", body: "Laten we teruggaan naar het gesprek.", back: "Terug naar Sparq" },
  talk: {
    greeting: ["Goedenacht", "Goedemorgen", "Goedemiddag", "Goedenavond"],
    listening: "{name} luistert. Waar wil je het over hebben?",
    choose: "Met wie wil je praten?",
    sayIt: "Zeg het gewoon hardop zodra het gesprek loopt.",
    noAgents: "Er is nog niemand om mee te praten.",
    noAgentsBody: "Maak een agent: geef hem een naam, een foto en een systeemprompt.",
    createAgent: "Maak een agent",
    thinking: "{name} denkt na",
    lookedUp: "Opgezocht",
    lookingUp: "Even opzoeken",
    actions: { get_current_time: "datum en tijd" },
    start: "Start gesprek",
    end: "Gesprek beëindigen",
    micOn: "Microfoon aanzetten",
    micOff: "Microfoon dempen",
    dropped: "De verbinding viel weg.",
    noConnect: "Kon het gesprek niet starten. Probeer het zo nog eens.",
    status: {
      connecting: "Verbinden…",
      micOff: "Microfoon staat uit",
      idle: "Ik luister…",
      user: "Ik hoor je",
      thinking: "Even nadenken…",
      bot: "{name} praat",
    },
  },
};

/** The languages the user can pick, by their own name. The first is the default. */
export const LANGUAGES = { en: "English", nl: "Nederlands" } as const;
export type Language = keyof typeof LANGUAGES;
const TEXTS: Record<Language, Texts> = { en, nl };

interface LanguageStore {
  language: Language;
  setLanguage: (language: Language) => void;
}

// Kept in localStorage: the choice survives a reload and works on the login page.
export const useLanguage = create<LanguageStore>()(
  persist((set) => ({ language: "en", setLanguage: (language) => set({ language }) }), {
    name: "sparq-language",
    // An unknown stored value (e.g. a removed language) falls back to the default.
    merge: (stored, current) => {
      const language = (stored as Partial<LanguageStore> | undefined)?.language;
      return language && language in TEXTS ? { ...current, language } : current;
    },
  }),
);

// The page's lang attribute follows the choice (screen readers, hyphenation).
const setLang = ({ language }: LanguageStore) => (document.documentElement.lang = language);
setLang(useLanguage.getState());
useLanguage.subscribe(setLang);

/** The texts in the chosen language, for components. */
export function useT(): Texts {
  return TEXTS[useLanguage((s) => s.language)];
}

/** The texts in the chosen language, outside components. */
export function texts(): Texts {
  return TEXTS[useLanguage.getState().language];
}
