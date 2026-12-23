"""Manager inbox boundaries and workflow controls."""

import unittest
from unittest.mock import MagicMock, patch

import frappe

from taxmate.api import manager_dashboard as inbox


class TestApprovalInbox(unittest.TestCase):
	def test_workflow_only_shows_permitted_submission_actions(self):
		doc = frappe._dict(state="Review", owner="demo@example.com")
		workflow = frappe._dict(
			workflow_state_field="state",
			states=[
				frappe._dict(state="Approved", doc_status="1"),
				frappe._dict(state="Returned", doc_status="0"),
			],
		)
		steps = [
			frappe._dict(action="Approve", next_state="Approved", allow_self_approval=1),
			frappe._dict(action="Independent review", next_state="Approved", allow_self_approval=0),
			frappe._dict(action="Return", next_state="Returned", allow_self_approval=1),
		]
		with (
			patch.object(frappe, "session", frappe._dict(user=doc.owner)),
			patch.object(inbox, "get_transitions", return_value=steps),
		):
			self.assertEqual(inbox._actions(doc, workflow), ["Approve"])
			doc.state = None
			self.assertEqual(inbox._actions(doc, workflow), [])
			self.assertEqual(inbox._actions(doc, None), ["Submit"])

	def test_rejects_other_company_or_multiple_grants(self):
		with (
			patch.object(inbox, "require_login"),
			patch.object(inbox, "spa_roles_of", return_value=["manager"]),
			patch.object(inbox, "user_companies") as companies,
		):
			for grants in ([], ["Other"], ["First", "Other"]):
				companies.return_value = grants
				with self.assertRaises(frappe.PermissionError):
					inbox.pending("First")

	def test_locks_reviewed_revision_and_rejects_replay(self):
		doc = MagicMock(company="First", doctype="Quotation", docstatus=0, modified="current")
		with (
			patch.object(inbox, "_require_manager"),
			patch.object(inbox, "assert_allowed_doctype"),
			patch.object(frappe, "get_list", return_value=["Q"]),
			patch.object(frappe, "get_doc", return_value=doc) as load,
			patch.object(inbox, "get_workflow_name", return_value=""),
		):
			for status, revision, action in [
				(0, "previous", "Submit"),
				(1, "current", "Submit"),
				(0, "current", "Cancel"),
			]:
				doc.docstatus = status
				with self.assertRaises((frappe.ValidationError, frappe.PermissionError)):
					inbox.approve("First", "Quotation", "Q", revision, action)
				load.assert_called_with("Quotation", "Q", for_update=True)
			doc.submit.assert_not_called()
