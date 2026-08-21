export interface Topic {
  id: string;
  title: string;
  category: string;
  prompt: string;
}

export const RANDOM_TOPICS: Topic[] = [
  {
    id: "agi-timeline",
    title: "AGI will arrive before 2030",
    category: "AI & Future",
    prompt: "Debate whether artificial general intelligence will arrive before 2030 and what that means for humanity.",
  },
  {
    id: "consciousness",
    title: "Can AI ever be truly conscious?",
    category: "Philosophy",
    prompt: "Is machine consciousness possible, and how would we even know if it happened?",
  },
  {
    id: "remote-work",
    title: "Remote work kills company culture",
    category: "Work & Society",
    prompt: "Does remote work fundamentally damage organizational culture, or does it liberate it?",
  },
  {
    id: "open-source",
    title: "Open-source AI is more dangerous than closed",
    category: "AI Policy",
    prompt: "Is open-sourcing powerful AI models a net positive or a serious safety risk?",
  },
  {
    id: "crypto-future",
    title: "Crypto will replace traditional banking by 2040",
    category: "Finance",
    prompt: "Will decentralized finance and cryptocurrency fundamentally displace traditional banking within 15 years?",
  },
  {
    id: "space-priority",
    title: "Space colonization should be humanity's top priority",
    category: "Science",
    prompt: "Should we prioritize Mars colonization over solving Earth's existing crises?",
  },
  {
    id: "social-media",
    title: "Social media has made us less empathetic",
    category: "Society",
    prompt: "Has social media degraded human empathy and real-world connection, or has it expanded it?",
  },
  {
    id: "nuclear-energy",
    title: "Nuclear energy is the only viable path to net-zero",
    category: "Climate",
    prompt: "Is nuclear energy essential to achieving net-zero emissions, or can renewables alone do it?",
  },
  {
    id: "ubi",
    title: "Universal Basic Income would destroy motivation",
    category: "Economics",
    prompt: "Would a universal basic income kill human motivation and productivity, or unleash human potential?",
  },
  {
    id: "quantum",
    title: "Quantum computing will break the internet within a decade",
    category: "Technology",
    prompt: "Is the quantum computing threat to current encryption a near-term crisis or overstated?",
  },
  {
    id: "gene-editing",
    title: "Gene editing in humans: liberation or eugenics?",
    category: "Ethics",
    prompt: "Is CRISPR-based human gene editing a medical breakthrough or a slippery slope to eugenics?",
  },
  {
    id: "simulation",
    title: "We are almost certainly living in a simulation",
    category: "Philosophy",
    prompt: "Evaluate Bostrom's simulation hypothesis — are we living in a computer simulation?",
  },
];

export const CATEGORIES = [
  "All", "AI & Future", "Philosophy", "Science", "Technology", "Society", "Economics", "Ethics", "Climate", "Finance", "Work & Society", "AI Policy"
];

export function getRandomTopic(): Topic {
  return RANDOM_TOPICS[Math.floor(Math.random() * RANDOM_TOPICS.length)];
}
