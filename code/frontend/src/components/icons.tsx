// Line icons, 24×24, in the current text colour.

function Icon({ d, className = "size-5" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`${className} shrink-0 fill-none stroke-current stroke-[1.8]`}>
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

type P = { className?: string };
export const TrashIcon = (p: P) => <Icon {...p} d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />;
export const PencilIcon = (p: P) => <Icon {...p} d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />;
export const StarIcon = (p: P) => <Icon {...p} d="m12 4 2.4 5 5.4.7-4 3.7 1 5.4L12 16.2 7.2 18.8l1-5.4-4-3.7 5.4-.7L12 4z" />;
export const LogoutIcon = (p: P) => <Icon {...p} d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10" />;
export const ChartIcon = (p: P) => <Icon {...p} d="M4 20h16M7 16v-5M12 16V5M17 16V9" />;
export const CalendarIcon = (p: P) => <Icon {...p} d="M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4" />;
export const BoardIcon = (p: P) => <Icon {...p} d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 8v8M12 8v4M16 8v6" />;
export const HomeIcon = (p: P) => <Icon {...p} d="M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-5h4v5" />;
export const CodeIcon = (p: P) => <Icon {...p} d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" />;
export const PlugIcon = (p: P) => <Icon {...p} d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0V8zM12 16v5" />;
export const MicIcon = (p: P) => <Icon {...p} d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />;
export const ChatIcon = (p: P) => <Icon {...p} d="M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 10h8M8 13h5" />;
export const BotIcon = (p: P) => <Icon {...p} d="M7 8h10a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3zM12 8V4M9.5 13v1M14.5 13v1" />;
export const SlidersIcon = (p: P) => <Icon {...p} d="M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4" />;
export const LockIcon = (p: P) => <Icon {...p} d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM12 15v2" />;
export const UserIcon = (p: P) => <Icon {...p} d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0" />;
export const UsersIcon = (p: P) => <Icon {...p} d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3 5" />;
export const SparkleIcon = (p: P) => <Icon {...p} d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7L19 16z" />;
export const WaveIcon = (p: P) => <Icon {...p} d="M4 11v2M8 8v8M12 5v14M16 9v6M20 11v2" />;
export const SpeakerIcon = (p: P) => <Icon {...p} d="M4 9h4l5-4v14l-5-4H4V9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />;
