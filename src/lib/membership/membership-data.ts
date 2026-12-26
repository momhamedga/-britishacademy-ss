//
import { Globe, BadgeCheck, Zap, Award, Users, CheckCircle2 } from 'lucide-react';

export const MEMBERSHIP_MISSION = {
  title: "Membership Program Mission",
  points: [
    "The British Academy aims to connect members through communication, developing fruitful relations, and enhancing cooperation between current and prospective members.",
    "British Academy membership reflects a candidate's professional and personal characteristics in terms of knowledge, skill, experience, and competence.",
    "British Academy membership also supports a career path to continually advance personal and professional performance."
  ]
};

export const MEMBERSHIP_ADVANTAGES = [
  { id: 1, text: "Distinct identity and high global position", icon: Globe }, //
  { id: 2, text: "Quality assurance in professional majors", icon: BadgeCheck }, //
  { id: 3, text: "Digital badges for professional impression", icon: Zap }, //
  { id: 4, text: "Official certificate with international recognition", icon: Award }, //
  { id: 5, text: "New cultures and networking opportunities", icon: Users }, //
  { id: 6, text: "Communication with field experts", icon: CheckCircle2 } //
];