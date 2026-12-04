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
  header: { home: "Sparq, home", logout: "Log out", language: "Language", settings: "Settings" },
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
    listening: "I'm listening. What would you like to talk about?",
    prompt: "What would you like to think through today?",
    starters: ["Help me make a decision", "Let's go over my week", "I want to spar about an idea"],
    sayIt: "Just say it out loud once the conversation is running.",
    thinking: "Sparq is thinking",
    lookedUp: "Looked up",
    lookingUp: "Looking up",
    actions: { get_current_time: "date and time" } as Record<string, string>,
    start: "Start conversation",
    end: "End conversation",
    micOn: "Turn microphone on",
    micOff: "Mute microphone",
    dropped: "The connection with Sparq dropped.",
    noConnect: "Couldn't connect to Sparq. Please try again in a moment.",
    status: {
      connecting: "Connecting…",
      micOff: "Microphone is off",
      idle: "Listening…",
      user: "I hear you",
      thinking: "Thinking…",
      bot: "Sparq is speaking",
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
  header: { home: "Sparq, home", logout: "Uitloggen", language: "Taal", settings: "Instellingen" },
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
    listening: "Ik luister. Waar wil je het over hebben?",
    prompt: "Waar wil je vandaag over sparren?",
    starters: ["Help me een knoop doorhakken", "Laten we mijn week doornemen", "Ik wil sparren over een idee"],
    sayIt: "Zeg het gewoon hardop zodra het gesprek loopt.",
    thinking: "Sparq denkt na",
    lookedUp: "Opgezocht",
    lookingUp: "Even opzoeken",
    actions: { get_current_time: "datum en tijd" },
    start: "Start gesprek",
    end: "Gesprek beëindigen",
    micOn: "Microfoon aanzetten",
    micOff: "Microfoon dempen",
    dropped: "De verbinding met Sparq viel weg.",
    noConnect: "Kon geen verbinding maken met Sparq. Probeer het zo nog eens.",
    status: {
      connecting: "Verbinden…",
      micOff: "Microfoon staat uit",
      idle: "Ik luister…",
      user: "Ik hoor je",
      thinking: "Even nadenken…",
      bot: "Sparq praat",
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
