import { studioFolder } from '../storage/paths';
import { propertyName } from '../storage/properties';

/**
 * Generates the shipped example `.base` file content (D-11, RESEARCH.md
 * Pattern 4). Hand-written YAML string — deliberately NOT built with a YAML
 * serialization library (RESEARCH.md Don't Hand-Roll): the schema is fixed
 * and small (a `filters` block + one `views` entry), so a template literal
 * is simpler than adding a dependency for it.
 *
 * The generated file scopes to the plugin's own notes — both by folder
 * (`studioFolder()`) AND by `type`, so a
 * pre-existing or future note elsewhere in the user's vault that happens to
 * set its own `type: prompt`/`type: agent` Property doesn't also show up
 * here (WR-04) — and groups them by `type` in a table view, showing `tags`
 * (and `platform`/the description for agent notes) — this is what makes success
 * criterion 2 concretely demonstrable rather than just theoretically
 * satisfied.
 *
 * D-19: the description is appended to `order` (after `platform`) so a brand
 * new vault's `.base` already surfaces the agent description as a table
 * column. This function only shapes the content shipped to a vault that
 * doesn't have the file yet — `main.ts`'s `shipExampleBase()` guard is what
 * makes that "new vault" scope real, by skipping the write entirely when
 * the file already exists. A `.base` a user already has (and may have hand
 * -edited) is never migrated or rewritten by this change (T-01-04).
 */
export function generateExampleBase(): string {
	return `filters:
  and:
    - 'file.folder == "${studioFolder()}"'
    - or:
        - 'type == "prompt"'
        - 'type == "agent"'
        - 'type == "skill"'
        - 'type == "instructions"'
views:
  - type: table
    name: "By Type & Tag"
    groupBy:
      property: type
      direction: ASC
    order:
      - file.name
      - type
      - tags
      - platform
      - ${propertyName('description')}
      - ${propertyName('destinations')}
`;
}
