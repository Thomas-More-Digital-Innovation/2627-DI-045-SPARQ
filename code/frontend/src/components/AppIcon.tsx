import { IconTile, type Tone } from "./IconTile";
import { BoardIcon, CalendarIcon, ChatIcon, CodeIcon, HomeIcon, PlugIcon, SparkleIcon, UsersIcon } from "./icons";

/** Icons an integration can name (backend: Integration.icon). Unknown names show a plug. */
const ICONS: Record<string, typeof PlugIcon> = {
  calendar: CalendarIcon, board: BoardIcon, home: HomeIcon, code: CodeIcon, plug: PlugIcon,
  chat: ChatIcon, users: UsersIcon, sparkle: SparkleIcon,
};

/** Categories in the catalogue, in this order; each has its colour. Unknown ones: "other". */
export const APP_CATEGORIES = ["planning", "communication", "dev", "data", "home", "other", "custom"] as const;
const TONES: Record<string, Tone> = {
  planning: "teal", communication: "lavender", dev: "lavender", data: "teal", home: "ember", other: "lavender",
  custom: "flame",
};

const known = (category: string) => ((APP_CATEGORIES as readonly string[]).includes(category) ? category : "other");

/** The icon of an app or integration: icon and colour from what it describes. */
export function AppIcon({ icon, category, className = "" }: { icon: string; category: string; className?: string }) {
  return <IconTile icon={ICONS[icon] ?? PlugIcon} tone={TONES[known(category)]} className={className} />;
}

/** Items grouped by category, in a fixed order; empty groups left out. */
export function byCategory<T>(items: T[], category: (item: T) => string) {
  return APP_CATEGORIES.map((c) => ({ category: c as string, items: items.filter((i) => known(category(i)) === c) }))
    .filter((g) => g.items.length > 0);
}
