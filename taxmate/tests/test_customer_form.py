"""Customer form checks against the installed site metadata and controllers."""

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from taxmate.api import customer, form_layout, resource
from taxmate.utils.company import get_default_company


class TestCustomerForm(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		if not get_default_company():
			from taxmate.utils.company import set_active_company

			company = frappe.db.get_value("Company", {}, "name")
			if company:
				set_active_company(company)

	def test_attach_pdf_requires_customer_write_and_print(self):
		with (
			patch.object(customer, "_customer") as scoped,
			patch("frappe.utils.print_format.attach_pdf", create=True) as attach,
		):
			doc = scoped.return_value
			doc.name = "QA"
			doc.check_permission.side_effect = frappe.PermissionError
			with self.assertRaises(frappe.PermissionError):
				customer.attach_pdf("QA")
			scoped.assert_called_once_with("QA", "write")
			doc.check_permission.assert_called_once_with("print")
			attach.assert_not_called()
			doc.check_permission.side_effect = None
			customer.attach_pdf("QA")
			attach.assert_called_once_with("Customer", "QA")

	def test_layout_matches_customer(self):
		meta = frappe.get_meta("Customer")
		tabs = form_layout.get("Customer")["tabs"]
		self.assertEqual(
			[t["id"] for t in tabs],
			[df.fieldname for df in meta.fields if df.fieldtype == "Tab Break" and not df.hidden],
		)
		fields = {
			f["fieldname"]: f
			for tab in tabs
			for section in tab["sections"]
			for col in section["columns"]
			for f in col
		}
		self.assertEqual(
			set(fields),
			{
				df.fieldname
				for df in meta.fields
				if not df.hidden
				and df.fieldtype not in form_layout._LAYOUT_ONLY
				and int(df.permlevel or 0) in meta.get_permlevel_access("read")
			},
		)
		for key in ("customer_group", "territory"):
			self.assertEqual(fields[key]["link_filters"], {"is_group": 0})
		self.assertEqual(fields["represents_company"]["mandatory_depends_on"], "is_internal_customer")
		self.assertEqual(
			[c["fieldname"] for c in fields["sales_team"]["columns"]],
			["sales_person", "allocated_percentage", "commission_rate"],
		)

	def test_quick_entry_and_edit(self):
		company = get_default_company()
		if not company:
			self.skipTest("Requires an active company")
		for quick in (False, True):
			with self.subTest(quick=quick):
				payload = {
					"doctype": "Customer",
					"custom_company": company,
					"customer_type": "Company",
					"customer_name": "TM Customer QA " + frappe.generate_hash(length=10),
				}
				if quick:
					payload.update(
						address_line1="QA street",
						city="Dubai",
						state="Dubai",
						country="United Arab Emirates",
						email_id="qa@example.invalid",
						mobile_no="+971501234567",
					)
				name = resource.insert(payload).get("name")
				doc = resource.get("Customer", name)
				linked = {
					key: doc.get(key) for key in ("customer_primary_contact", "customer_primary_address")
				}
				for value in linked.values():
					self.assertEqual(bool(value), quick)
				doc["customer_details"] = "QA edit"
				resource.save(doc)
				updated = resource.get("Customer", name)
				self.assertEqual(updated["customer_details"], "QA edit")
				for key, value in linked.items():
					self.assertEqual(updated.get(key), value)
					self.assertFalse(customer.duplicate(name).get(key))

	def test_outside_active_company(self):
		other = frappe.db.get_value("Customer", {"custom_company": ["!=", get_default_company()]}, "name")
		if not other:
			self.skipTest("Requires customers in two companies")
		for method in (
			customer.activity,
			customer.duplicate,
			customer.overview,
			customer.items,
			customer.transactions,
			customer.receivables,
		):
			with self.subTest(method=method.__name__), self.assertRaises(frappe.PermissionError):
				method(other)

	def test_restricted_link_lookup(self):
		with self.assertRaises(frappe.PermissionError):
			customer.lookup("User Permission")

	def _make_customer(self):
		company = get_default_company()
		if not company:
			self.skipTest("Requires an active company")
		return resource.insert(
			{
				"doctype": "Customer",
				"customer_name": "TM Customer QA " + frappe.generate_hash(length=10),
				"customer_type": "Company",
				"custom_company": company,
			}
		)["name"]

	def test_batch_and_list_fields(self):
		from taxmate.api.list_view import list_view_spec

		spec = list_view_spec("Customer")
		columns = spec["columns"] + spec["extra_columns"]
		keys = {c["fieldname"] for c in columns}
		self.assertEqual(len(columns), len(keys))
		self.assertTrue(set(spec["editable"]) <= keys)
		self.assertIn("on_hold", spec["editable"])
		self.assertEqual(spec["permissions"]["delete"], bool(frappe.has_permission("Customer", "delete")))
		first, second = self._make_customer(), self._make_customer()
		self.assertEqual(customer.batch([first, second, first], "edit", "1", "on_hold"), 2)
		for name in (first, second):
			self.assertEqual(frappe.db.get_value("Customer", name, "on_hold"), 1)
		for invalid in ([], [first] * 51):
			with self.assertRaises(frappe.ValidationError):
				customer.batch(invalid, "edit", "0", "on_hold")
		with self.assertRaises(frappe.ValidationError):
			customer.batch([first], "edit", "other", "custom_company")
		with self.assertRaises(frappe.ValidationError):
			customer.batch([first], "edit", "yes", "on_hold")
		other = frappe.db.get_value("Customer", {"custom_company": ["!=", get_default_company()]}, "name")
		if other:
			with self.assertRaises(frappe.PermissionError):
				customer.batch([first, other], "edit", "0", "on_hold")
			self.assertEqual(frappe.db.get_value("Customer", first, "on_hold"), 1)
			with self.assertRaises(frappe.PermissionError):
				customer.print_selected(frappe.as_json([first, other]))
		with patch("taxmate.api.printing.render", return_value={"html": "example"}) as render:
			printed = customer.print_selected(frappe.as_json([first, second, first]))
			self.assertEqual(render.call_count, 2)
			self.assertEqual(printed["html"].count("example"), 2)

	def test_comment_reference_and_personal_actions(self):
		name, other = self._make_customer(), self._make_customer()
		customer.annotate(name, "comment", "Original")
		ref = next(c["comment"] for c in customer.activity(name)["comments"] if c.get("comment"))
		with self.assertRaises(frappe.PermissionError):
			customer.annotate(other, "edit", "Wrong record", comment=ref)
		customer.annotate(name, "edit", "Updated", comment=ref)
		self.assertIn("Updated", frappe.db.get_value("Comment", ref, "content"))
		for action, liked in (("like", True), ("unlike", False)):
			customer.batch([name], action)
			self.assertEqual(customer.activity(name)["liked"], liked)
		if customer.activity(name)["delete_comment"]:
			customer.annotate(name, "delete_comment", ref, comment=ref)
			self.assertFalse(frappe.db.exists("Comment", ref))
		else:
			with self.assertRaises(frappe.PermissionError):
				customer.annotate(name, "delete_comment", ref, comment=ref)

	def test_share_and_assignment_options(self):
		user = next(
			(row["value"] for row in customer.lookup("User") if row["value"] != frappe.session.user), None
		)
		if not user:
			self.skipTest("Requires a second company member")
		name = self._make_customer()
		with (
			patch("frappe.share.enqueue_create_notification") as share,
			patch("frappe.desk.form.assign_to.enqueue_create_notification") as assign,
			patch("frappe.sendmail"),
		):
			customer.collaborate(name, "share", user)
			share.assert_not_called()
			customer.collaborate(name, "share", user, notify=True)
			self.assertEqual(share.call_args.args[0], user)
			self.assertIn(user, customer.activity(name)["shared"])
			customer.collaborate(name, "assign", user, priority="High", due="2030-01-01", description="Test")
			self.assertEqual(assign.call_args.args[0], user)
			self.assertIn(user, customer.activity(name)["assigned"])
			customer.collaborate(name, "unassign", user)
			customer.collaborate(name, "unshare", user)
			self.assertNotIn(user, customer.activity(name)["assigned"])
			self.assertNotIn(user, customer.activity(name)["shared"])

	def test_email_envelope_and_history(self):
		if not frappe.db.exists("Email Account", {"enable_outgoing": 1}):
			self.skipTest("Requires an outgoing email account")
		name = self._make_customer()
		with patch("frappe.sendmail") as mail, patch("frappe.enqueue"):
			customer.annotate(
				name,
				"email",
				"Test content",
				subject="Test message",
				recipient="qa@example.invalid",
				cc="copy@example.invalid",
				bcc="blind@example.invalid",
			)
			self.assertEqual(mail.call_args.kwargs["reference_name"], name)
			self.assertIn("copy@example.invalid", mail.call_args.kwargs["cc"])
			self.assertIn("blind@example.invalid", mail.call_args.kwargs["bcc"])
			self.assertTrue(
				any(row.get("subject") == "Test message" for row in customer.activity(name)["comments"])
			)

	def test_customer_card_primary_and_unlink(self):
		name = resource.insert(
			{
				"doctype": "Customer",
				"custom_company": get_default_company(),
				"customer_type": "Company",
				"customer_name": "TM card QA " + frappe.generate_hash(length=9),
				"address_line1": "Test street",
				"city": "Dubai",
				"state": "Dubai",
				"country": "United Arab Emirates",
				"email_id": "qa@example.invalid",
			}
		)["name"]
		other = self._make_customer()
		for kind in ("Contact", "Address"):
			field = "customer_primary_" + kind.lower()
			target = frappe.db.get_value("Customer", name, field)
			self.assertTrue(target)
			with self.assertRaises(frappe.PermissionError):
				customer.change_link(other, kind, target, "primary", "")
			with self.assertRaises(frappe.ValidationError):
				customer.change_link(name, kind, target, "unset", "stale")
			for action in ("unset", "primary", "unlink"):
				modified = str(frappe.db.get_value("Customer", name, "modified"))
				customer.change_link(name, kind, target, action, modified)
				self.assertEqual(
					frappe.db.get_value("Customer", name, field) or None,
					target if action == "primary" else None,
				)
			self.assertTrue(frappe.db.exists(kind, target))
			self.assertFalse(frappe.get_doc("Customer", name).is_linked_to_self(kind, target))

	def test_activity_paging(self):
		name = self._make_customer()
		customer.annotate(name, "comment", "First")
		customer.batch([name], "edit", "1", "on_hold")
		customer.annotate(name, "comment", "Second")
		full = customer.activity(name)
		self.assertIsNone(full["cursor"])
		rows = []
		cursor = None
		for _ in range(len(full["comments"])):
			page = customer.activity(name, limit=1, cursor=cursor)
			rows.extend(page["comments"])
			cursor = page["cursor"]
			if cursor is None:
				break
		self.assertIsNone(cursor)
		self.assertEqual(rows, full["comments"])
		self.assertGreaterEqual(len(rows), 3)
