"""Internal attachment writer for private UAE workpapers and provider documents."""

import frappe
from frappe.utils.file_manager import get_content_hash


def save_file(
	filename: str, content: str | bytes, doctype: str, name: str, *, is_private: int, df: str | None = None
):
	"""Let File create the blob and register rollback cleanup within the same insert."""
	if not is_private or not content or not name:
		raise frappe.ValidationError
	attachment = {
		"attached_to_doctype": doctype,
		"attached_to_name": name,
		"attached_to_field": df,
		"is_private": 1,
	}
	existing = frappe.db.exists("File", {**attachment, "content_hash": get_content_hash(content)})
	if existing:
		return frappe.get_doc("File", existing)
	return frappe.get_doc(doctype="File", file_name=filename, content=content, **attachment).insert()
