import { join } from 'node:path';

import { marker, renderAgentsMd } from './render.mjs';

/**
 * How each agent loads the rules. Supporting a new agent means adding one profile here.
 *
 * - description: shown by `agentgov list` and the interactive prompt.
 * - requires:    other profiles installed automatically when this one is selected.
 * - rules:       files rendered from `.claude/rules/*.md`, written to `dir` with `extension`.
 *                `frontmatter(paths)` receives the rule's glob list (empty when it applies
 *                everywhere) and returns the YAML lines the agent reads to scope the rule,
 *                or null for no frontmatter. A profile may instead declare
 *                `variants(paths)` returning [{ suffix, frontmatter }] to expand one rule
 *                into several files (suffix '' keeps `<name><extension>`).
 * - file:        one file rendered from the project's CLAUDE.md by `render(claudeMd, generator)`.
 * - stackDirs:   folders of the stack copied into the project at init.
 */
export const PROFILES = {
  claude: {
    description: 'Claude Code: CLAUDE.md, .claude/rules/ and .claude/commands/',
    stackDirs: [join('.claude', 'commands')],
  },
  copilot: {
    description: 'GitHub Copilot: .github/instructions/*.instructions.md',
    rules: {
      dir: join('.github', 'instructions'),
      extension: '.instructions.md',
      frontmatter: (paths) => `applyTo: ${JSON.stringify(paths.length ? paths.join(', ') : '**')}`,
    },
  },
  windsurf: {
    description: 'Windsurf / Devin Desktop: .windsurf/rules/*.md',
    rules: {
      dir: join('.windsurf', 'rules'),
      extension: '.md',
      // Windsurf documents a single glob pattern per rule file, so a rule with
      // several paths expands to one file per glob. A rule that applies
      // everywhere (no paths, or **/* / ** among them) stays always_on.
      variants: (paths) => {
        if (!paths.length || paths.some((p) => p === '**/*' || p === '**')) {
          return [{ suffix: '', frontmatter: 'trigger: always_on' }];
        }
        if (paths.length === 1) {
          return [{ suffix: '', frontmatter: `trigger: glob\nglobs: ${JSON.stringify(paths[0])}` }];
        }
        return paths.map((path, i) => ({
          suffix: `-${i + 1}`,
          frontmatter: `trigger: glob\nglobs: ${JSON.stringify(path)}`,
        }));
      },
    },
  },
  agents: {
    description: 'AGENTS.md: Devin, Codex, Cursor, Junie, Amp, OpenCode and other agents',
    file: {
      path: 'AGENTS.md',
      render: (claudeMd, generator) => renderAgentsMd(claudeMd, 'CLAUDE.md', generator),
    },
  },
  gemini: {
    description: 'Gemini CLI: GEMINI.md (imports AGENTS.md)',
    requires: ['agents'],
    file: {
      path: 'GEMINI.md',
      render: (_claudeMd, generator) => `${marker('AGENTS.md', generator)}\n\n@./AGENTS.md\n`,
    },
  },
};
