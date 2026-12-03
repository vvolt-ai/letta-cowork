"""Read-only written-contract checks; not model-behavior or permission tests."""
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
SKILL = (ROOT / 'SKILL.md').read_text(encoding='utf-8')
TEMPLATES = (ROOT / 'references/workflow-templates.md').read_text(encoding='utf-8')
CASES = (ROOT / 'references/acceptance-cases.md').read_text(encoding='utf-8')


class SkillContract(unittest.TestCase):
    def test_metadata_and_size_are_valid(self):
        self.assertTrue(SKILL.startswith('---\n'))
        self.assertIn('name: developing-software\n', SKILL)
        description = re.search(r'^description: (.+)$', SKILL, re.M).group(1)
        self.assertLessEqual(len(description), 1024)
        self.assertIn('version: "1.0.0"', SKILL)
        self.assertLess(len(SKILL.splitlines()), 500)
        self.assertNotIn('[TODO:', SKILL)

    def test_workflow_order_requires_approval_and_documentation_before_implementation(self):
        stages = ['## 1. Establish scope', '## 2. Confirm the scenario', '## 3. Present the implementation plan', '## 4. Prepare missing project context', '## 5. Implement the approved logic', '## 6. Test changed scenarios', '## 7. Save reusable project memory', '## 8. Return a complete']
        positions = [SKILL.index(stage) for stage in stages]
        self.assertEqual(positions, sorted(positions))
        self.assertIn('Then stop and wait.', SKILL)
        self.assertIn('After plan approval', SKILL)
        self.assertIn('before changing application code', SKILL)

    def test_bug_scenario_gate_and_root_cause_evidence_are_explicit(self):
        for phrase in ['Ask the user to confirm the scenario', 'Ask one focused question', 'do not ask them to repeat screenshots', 'observations, hypotheses and confirmed causes', 'Diagnostic approval is not approval', 'label the cause unconfirmed']:
            self.assertIn(phrase, SKILL)

    def test_plan_names_files_logic_validation_and_memory_scope(self):
        for phrase in ['Affected files', 'Logic details', 'Test cases and validation', 'Risks and rollout', 'Memory work', 'Do you approve this plan']:
            self.assertIn(phrase, SKILL)
        for phrase in ['Current → proposed logic', 'File / bounded path scope', 'Documentation prerequisites', 'Separate approvals still required']:
            self.assertIn(phrase, TEMPLATES)

    def test_separate_authorities_and_scope_changes_remain_gated(self):
        for phrase in ['Plan approval does not authorize', 'committing', 'pushing', 'deploying/publishing', 'business-system writes', 'material change of approach', 'tool availability is not approval']:
            self.assertIn(phrase, SKILL)
        self.assertIn('Review-only requests stay read-only', SKILL)

    def test_memory_contract_reuses_docs_without_silent_bootstrap_or_memfs_sync(self):
        for phrase in ['bootstrap `.cowork`', '.cowork/memory/functional.md', '.cowork/memory/technical.md', 'Reuse equivalent existing files', 'No continuous background capture']:
            self.assertIn(phrase, SKILL)
        for phrase in ['Functional notes', 'Technical notes', 'source-linked summary', 'An uncommitted note is saved locally']:
            self.assertIn(phrase, TEMPLATES)
        self.assertIn('Do not copy/sync between them', SKILL)
        self.assertIn('principal-restricted results are not automatically safe', SKILL)

    def test_regressions_validation_levels_and_honest_limits(self):
        for phrase in ['failure before the fix and success after', 'negative, boundary and neighboring cases', 'static, mocked, unit, integration, browser and physical', 'never promise no unexpected breakage', 'Do not disable tests']:
            self.assertIn(phrase, SKILL)
        self.assertIn('What changed | Why', TEMPLATES)
        self.assertIn('Project memory updated', TEMPLATES)
        self.assertIn('committed', TEMPLATES)
        self.assertIn('human-visible/live acceptance', TEMPLATES)

    def test_acceptance_cases_cover_gate_boundaries_without_live_business_tests(self):
        for phrase in ['diagnostic work only', 'memory is missing', 'Monorepo', 'tenant/session', 'principal-restricted', 'read-only review', 'Production schema/data']:
            self.assertIn(phrase, CASES)
        self.assertIn('not proof that a model follows', CASES)
        self.assertIn('synthetic', CASES)

    def test_local_resource_links_resolve_inside_skill(self):
        for target in re.findall(r'\]\(([^)]+)\)', SKILL):
            if '://' in target or target.startswith('#'):
                continue
            path = (ROOT / target.split('#', 1)[0]).resolve()
            self.assertTrue(path.is_relative_to(ROOT))
            self.assertTrue(path.is_file(), target)
            self.assertFalse(path.is_symlink())

    def test_distribution_contains_only_the_intended_resources(self):
        files = {p.relative_to(ROOT).as_posix() for p in ROOT.rglob('*') if p.is_file()}
        self.assertEqual(files, {'SKILL.md', 'references/workflow-templates.md', 'references/acceptance-cases.md', 'scripts/test_skill_contract.py'})
        for text in [SKILL, TEMPLATES, CASES]:
            self.assertNotIn('/Users/', text)
            self.assertNotIn('-----BEGIN PRIVATE KEY-----', text)


if __name__ == '__main__':
    unittest.main()
