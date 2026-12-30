import { coauthorCredit, publications, roles } from "@/content/experience";
import { profile } from "@/content/profile";
import { moreProducts, projects } from "@/content/work";
import type { ResolvedFacts } from "@/facts/store";

/**
 * The homepage as Markdown, built from the same content the HTML uses.
 * Served to clients that ask for `text/markdown`, and at `/index.md`.
 */
export function renderHomeMarkdown(facts: ResolvedFacts): string {
  const contributions = facts.githubContributions;
  const lines = [
    `# ${profile.name}`,
    "",
    `${profile.role} in ${profile.location}. ${profile.summary}`,
    "",
    `${contributions.text} ${contributions.label} ([source](${contributions.source})).`,
    "",
    "## Work",
    "",
    ...projects.map((project) => {
      const numbers = project.facts
        .map((id) => `${facts[id].text} ${facts[id].label} ([source](${facts[id].source}))`)
        .join("; ");
      return `- [${project.name}](${project.url}) (${project.kind}): ${project.summary} ${numbers}.`;
    }),
    ...moreProducts.map((product) => {
      const extras = product.extraLinks?.length
        ? ` Explore ${product.extraLinks.map((extra) => `[${extra.label}](${extra.url})`).join(" and ")}.`
        : "";
      return `- [${product.name}](${product.url}): ${product.summary}${extras}`;
    }),
    `- Studio: [Jackalope Digital](https://jackalope.digital).`,
    "",
    "## Experience",
    "",
    ...roles.map(
      (role) =>
        `- **${role.company}**, ${role.title} (${formatPeriod(role.start, role.end)}). ${role.summary}`,
    ),
    "",
    "## Writing and press",
    "",
    ...publications.map(
      (publication) =>
        `- [${publication.title}](${publication.url}). ${publication.venue}, ${publication.year}. ${coauthorCredit(publication)}${publication.summary}`,
    ),
    "",
    `Education: ${profile.education}.`,
    "",
    "## Contact",
    "",
    ...profile.links.map((link) => `- [${link.label}](${link.url})`),
    "",
    `Resume: ${profile.url}/resume/ (PDF: ${profile.url}${profile.resumePdf}, JSON: ${profile.url}/resume.json)`,
    "",
    `MCP server: ${profile.url}/mcp (Streamable HTTP, no sign-in). Source for this site: ${profile.repository}`,
    "",
  ];
  return lines.join("\n");
}

export function formatPeriod(start: string, end?: string): string {
  return `${start.slice(0, 4)} to ${end ? end.slice(0, 4) : "present"}`;
}

/** True when the client prefers Markdown over HTML, as coding agents do. */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const quality = (type: string) => {
    const entry = accept.split(",").find((part) => part.trim().toLowerCase().startsWith(type));
    if (!entry) return 0;
    const q = /;\s*q=([\d.]+)/.exec(entry)?.[1];
    return q === undefined ? 1 : Number(q);
  };
  const markdown = quality("text/markdown");
  return markdown > 0 && markdown >= quality("text/html");
}
