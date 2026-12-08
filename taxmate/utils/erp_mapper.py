"""Load an ERPNext Create-button function from the module that actually exports it.

ERPNext 16 moved those mappers out of the DocType controller into a sibling
``mapper.py``. TaxMate still has to run on benches that export them from the
controller. Callers pass the controller path they used before the move.

Callers: taxmate/api/material_request.py, sales_order.py, delivery_note.py,
purchase_order.py, purchase_receipt.py, accounts.py, linked_docs.py,
quotation.py, lead.py, supplier_quotation.py.
"""

from __future__ import annotations

import importlib
from collections.abc import Callable
from typing import Any


def load_erp(controller: str, name: str) -> Callable[..., Any]:
	"""Return ``name`` from ``<package>.mapper`` when that module has it, else from the controller."""
	package = controller.rsplit(".", 1)[0]
	found_module = False
	for module_name in (f"{package}.mapper", controller):
		try:
			module = importlib.import_module(module_name)
		except ModuleNotFoundError:
			continue
		found_module = True
		fn = getattr(module, name, None)
		if callable(fn):
			return fn
	if not found_module:
		raise ImportError(f"Neither {package}.mapper nor {controller} could be imported")
	raise ImportError(f"{name} is not exported by {package}.mapper or {controller}")
