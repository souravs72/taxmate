"""Manager inbox boundaries and workflow controls."""

import unittest
from unittest.mock import MagicMock, patch

import frappe

from taxmate.api import draft_review as review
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
			patch.object(inbox, "guard_submission"),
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


class TestDraftReview(unittest.TestCase):
	def test_empty_and_oversized_remarks(self):
		with patch.object(inbox, "_require_manager"):
			for action, reason in [("Rejected", "  "), ("Returned", "a" * 1001), ("Submit", "OK")]:
				with self.assertRaises(frappe.ValidationError):
					review.decide("First", "Quotation", "Q", "date", action, reason)

	def test_native_submission_block_and_release(self):
		doc = frappe._dict(doctype="Purchase Receipt", creation="2026-12-01")
		with patch.object(review, "_last") as last:
			for decision in ("Returned", "Rejected"):
				last.return_value = frappe._dict(decision=decision)
				with self.assertRaises(frappe.PermissionError):
					review.guard_submission(doc)
			last.return_value = frappe._dict(decision="Resubmitted")
			review.guard_submission(doc)
			last.return_value = None
			review.guard_submission(doc)

	def test_revision_ignores_automatic_timestamps_and_recreated_row_names(self):
		doc = MagicMock(modified_by="author", owner="author", modified="2026-12-02")
		doc.as_dict.return_value = {
			"modified": "2026-12-01",
			"posting_time": "10:00",
			"items": [{"name": "row-a", "qty": 1}],
		}
		last = frappe._dict(draft_modified="2026-12-01", revision_digest=review._digest(doc))
		doc.as_dict.return_value = {
			"modified": "2026-12-02",
			"posting_time": "10:30",
			"items": [{"name": "row-b", "qty": 1}],
		}
		self.assertFalse(review._corrected(doc, last))
		doc.as_dict.return_value["items"][0]["qty"] = 2
		self.assertTrue(review._corrected(doc, last))
		doc.modified_by = "someone else"
		self.assertFalse(review._corrected(doc, last))

	def test_only_current_creator_can_resubmit_once(self):
		doc = MagicMock(owner="author", docstatus=0, modified="2026-12-03")
		with (
			patch.object(review, "_draft", return_value=doc),
			patch.object(frappe, "session", frappe._dict(user="other")),
			patch.object(review, "_last") as last,
			patch.object(review, "_record") as record,
		):
			args = ("First", "Quotation", "Q", "2026-12-03", "current")
			with self.assertRaises(frappe.PermissionError):
				review.resubmit(*args)
			frappe.session.user = "author"
			for state, token in [("Resubmitted", "current"), ("Returned", "stale")]:
				last.return_value = frappe._dict(decision=state, name=token)
				with self.assertRaises(frappe.ValidationError):
					review.resubmit(*args)
			record.assert_not_called()
