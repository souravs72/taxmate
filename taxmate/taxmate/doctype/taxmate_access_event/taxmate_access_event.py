import frappe
from frappe.model.document import Document


class TaxMateAccessEvent(Document):
	def validate(self):
		if not self.is_new():
			raise frappe.PermissionError

	def on_trash(self):
		raise frappe.PermissionError
