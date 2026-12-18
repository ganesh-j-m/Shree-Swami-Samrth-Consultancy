import { useTitle } from "@/lib/hooks";
import { PageHeader } from "@/components/ui";
import { Announcements } from "@/components/Announcements";
export default function Messages() { useTitle("Messages"); return <><PageHeader title="Messages & reminders" subtitle="Messages that need an action stay here until you complete them or the Admin closes them." /><Announcements /></>; }
