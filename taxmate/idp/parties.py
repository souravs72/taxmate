# Copyright (c) 2026, Ascra Technologies and contributors
# For license information, please see license.txt

"""Who is on a scanned invoice, and which of them is the counterparty.

Pure, no I/O. An invoice prints up to two parties: the seller (letterhead,
first TRN) and the buyer ("Bill To", second TRN). Each one's TRN, address and
phone stay with that party, never mixed. The counterparty is the one that is
not the clerk's own company:

- Purchase: the seller. If the seller is us, the buyer.
- Sales: the buyer. If no buyer is printed (a till receipt), the seller,
  unless the seller is us.

Callers: taxmate.idp.masters.resolve_counterparty (wiring), tests.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, replace
from typing import Any

from taxmate.uae.constants import UAE_EMIRATES

SELLER = "seller"
BUYER = "buyer"

_SELLER_NAME_KEYS = (
	"supplier",
	"supplier_name",
	"vendor",
	"vendor_name",
	"seller",
	"seller_name",
	"bill_from",
	"sold_by",
	"company_name",
)
_BUYER_NAME_KEYS = ("customer", "customer_name", "buyer", "buyer_name", "client", "bill_to", "sold_to")
_SELLER_TRN_KEYS = ("supplier_trn", "seller_trn", "vendor_trn", "supplier_tax_id")
_BUYER_TRN_KEYS = ("customer_trn", "buyer_trn", "customer_tax_id")
_SELLER_ADDRESS_KEYS = (
	"supplier_address",
	"seller_address",
	"vendor_address",
	"company_address",
	"from_address",
)
_BUYER_ADDRESS_KEYS = (
	"customer_address",
	"billing_address",
	"bill_to_address",
	"buyer_address",
	"bill_address",
)
_SELLER_PHONE_KEYS = ("supplier_phone", "seller_phone", "vendor_phone")
_BUYER_PHONE_KEYS = ("customer_phone", "buyer_phone")
_SELLER_EMAIL_KEYS = ("supplier_email", "seller_email", "vendor_email")
_BUYER_EMAIL_KEYS = ("customer_email", "buyer_email")

_TRN_RE = re.compile(
	r"(?:\bTRN(?:\s*(?:No\.?|Number|#))?|Tax\s*Registration\s*(?:Number|No\.?)|VAT\s*Reg(?:istration)?\.?\s*(?:No\.?|Number)?)"
	r"\s*[:#.]?\s*((?:\d[\s-]?){15})",
	re.IGNORECASE,
)
_PHONE_LINE_RE = re.compile(r"\b(?:TEL|PHONE|PH|MOB(?:ILE)?|CALL)\b\.?\s*[:#.]?\s*(.+)", re.IGNORECASE)
_PHONE_RE = re.compile(r"\+?\d[\d\s-]{6,16}\d")
_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_BUYER_MARK_RE = re.compile(
	r"(?:\b(?:Bill(?:ed)?\s*To|Sold\s*To|Ship\s*To)\b\s*:?|\b(?:Customer(?:\s*Name)?|Buyer)\s*:)",
	re.IGNORECASE,
)
_DOC_TITLE_RE = re.compile(
	r"^\W*(?:(?:SIMPLIFIED|CASH|SALES|RETAIL)\s+)?(?:TAX\s+INVOICE|INVOICE|RECEIPT|CREDIT\s+NOTE|DEBIT\s+NOTE)\b",
	re.IGNORECASE,
)
# Greeting lines above a till-slip letterhead are not the shop's name.
_GREETING_RE = re.compile(r"^\W*(?:WELCOME(?:\s+TO)?|THANK\s+YOU|THANKS)\b\W*$", re.IGNORECASE)
# "Customer: CASH" on a till slip names no buyer.
_WALK_IN_RE = re.compile(
	r"^\W*(?:cash(?:\s+customer)?|walk[\s-]*in(?:\s+customer)?|counter\s+sale)\W*$", re.IGNORECASE
)
_ADDRESS_WORD_RE = re.compile(
	r"\b(?:shop|office|flat|unit|suite|floor|bldg|building|tower|plaza|centre|center|mall|"
	r"street|st\.?|road|rd\.?|avenue|ave|p\.?\s*o\.?\s*box|po\s*box|plot|block|warehouse|"
	r"industrial|area|bay|district|zone|city|near|opp\.?|marina|jlt|difc|jafza)\b",
	re.IGNORECASE,
)
_COUNTRY_TOKENS = frozenset({"uae", "u.a.e", "u a e", "united arab emirates"})
_TABLE_HEAD_RE = re.compile(
	r"\b(?:Qty|Quantity|Description|Item\s*Code|Invoice\s*(?:No|Date|#)|Date)\b", re.IGNORECASE
)
# A letterhead is a handful of lines; anything longer is not a header block.
_MAX_BLOCK = 10
_BUYER_BLOCK = 6


@dataclass(frozen=True)
class PrintedParty:
	"""One party as printed. Empty strings mean "not on the document"."""

	name: str = ""
	tax_id: str = ""
	address_line1: str = ""
	address_line2: str = ""
	city: str = ""
	emirate: str = ""
	phone: str = ""
	email: str = ""

	def has_address(self) -> bool:
		return bool(self.address_line1 and self.city and self.emirate)

	def as_dict(self) -> dict[str, str]:
		return asdict(self)


def clean_trn(value: Any) -> str:
	digits = re.sub(r"\D", "", str(value or ""))
	return digits if len(digits) == 15 else ""


def same_name(left: str, right: str) -> bool:
	"""Legal names match after case, punctuation and LLC-style suffixes are ignored."""

	def key(text: str) -> str:
		text = re.sub(r"[^a-z0-9 ]", " ", str(text or "").lower())
		text = re.sub(
			r"\b(?:llc|l l c|fze|fzco|fz llc|co|company|est|establishment|ltd|limited|the)\b", " ", text
		)
		return re.sub(r"\s+", " ", text).strip()

	a, b = key(left), key(right)
	return bool(a) and a == b


def emirate_in(text: str) -> str:
	compact = re.sub(r"[^a-z]", "", str(text or "").lower())
	for emirate in UAE_EMIRATES:
		if re.sub(r"[^a-z]", "", emirate.lower()) in compact:
			return emirate
	return ""


# Towns printed without their emirate. Each is in exactly one emirate.
_TOWN_EMIRATE = {
	"al ain": "Abu Dhabi",
	"ruwais": "Abu Dhabi",
	"khor fakkan": "Sharjah",
	"kalba": "Sharjah",
	"hatta": "Dubai",
	"jebel ali": "Dubai",
}


def _town(text: str) -> str:
	return re.sub(r"\s+", " ", re.sub(r"[^a-z ]", " ", str(text or "").lower())).strip()


def resolve_city_emirate(city: str | None, state: str | None) -> tuple[str, str]:
	"""(city, emirate) for a UAE address.

	The emirate must be one of UAE_EMIRATES: from the state, else the city,
	else a known town. An area such as Deira is not an emirate. With no city
	printed the emirate is the city, as UAE addresses read (Dubai, Dubai).
	"""
	city = str(city or "").strip()
	emirate = emirate_in(state or "") or emirate_in(city) or _TOWN_EMIRATE.get(_town(city), "")
	return (city or emirate), emirate


def first_phone(text: str) -> str:
	match = _PHONE_RE.search(str(text or ""))
	return re.sub(r"\s+", " ", match.group(0)).strip() if match else ""


def split_address(lines: list[str]) -> tuple[str, str, str, str]:
	"""(line1, line2, city, emirate) from printed address lines.

	UAE addresses print the emirate last. The emirate is also the city unless a
	separate city is named. Area lines (Business Bay) go to line 2.
	"""
	parts: list[str] = []
	for line in lines:
		for chunk in re.split(r"[,\n]", line):
			chunk = chunk.strip(" -")
			if chunk:
				parts.append(chunk)
	emirate = ""
	kept: list[str] = []
	for part in parts:
		bare = re.sub(r"[^a-z. ]", "", part.lower()).strip()
		found = emirate_in(part)
		if (
			found
			and len(re.sub(r"[^a-z]", "", part.lower())) <= len(re.sub(r"[^a-z]", "", found.lower())) + 6
		):
			emirate = emirate or found
			continue
		if bare in _COUNTRY_TOKENS:
			continue
		kept.append(part)
	if not emirate:
		emirate = next((emirate_in(p) for p in parts if emirate_in(p)), "")
	# A named town (Al Ain) is the city; the emirate stays the emirate.
	city = ""
	for part in kept[1:]:
		town = _TOWN_EMIRATE.get(_town(part))
		if town and (not emirate or town == emirate):
			city, emirate = part, town
			kept = [p for p in kept if p is not part]
			break
	line1 = kept[0] if kept else ""
	line2 = ", ".join(kept[1:])
	return line1, line2, city or emirate, emirate


def _first(header: dict[str, Any], keys: tuple[str, ...]) -> str:
	for key in keys:
		value = header.get(key)
		if isinstance(value, str) and value.strip():
			return value.strip()
	return ""


def _from_header(header: dict[str, Any], *, seller: bool) -> PrintedParty:
	name_keys = _SELLER_NAME_KEYS if seller else _BUYER_NAME_KEYS
	trn_keys = _SELLER_TRN_KEYS if seller else _BUYER_TRN_KEYS
	addr_keys = _SELLER_ADDRESS_KEYS if seller else _BUYER_ADDRESS_KEYS
	phone_keys = _SELLER_PHONE_KEYS if seller else _BUYER_PHONE_KEYS
	email_keys = _SELLER_EMAIL_KEYS if seller else _BUYER_EMAIL_KEYS
	raw_addr = _first(header, addr_keys)
	line1 = line2 = city = emirate = ""
	if raw_addr:
		line1, line2, city, emirate = split_address([raw_addr])
	return PrintedParty(
		name=_first(header, name_keys),
		tax_id=clean_trn(_first(header, trn_keys)),
		address_line1=line1,
		address_line2=line2,
		city=city,
		emirate=emirate,
		phone=first_phone(_first(header, phone_keys)),
		email=_first(header, email_keys),
	)


def _blocks(body: str) -> tuple[list[str], list[str]]:
	"""Seller block (top of page until the document title or Bill To) and buyer block."""
	lines = [line.strip() for line in str(body or "").splitlines()]
	seller: list[str] = []
	seller_done = False
	for line in lines:
		if not line:
			continue
		if _BUYER_MARK_RE.match(line) or (_DOC_TITLE_RE.match(line) and len(line) < 32):
			seller_done = True
			break
		if not seller and _GREETING_RE.match(line):
			continue
		if len(seller) >= _MAX_BLOCK:
			# No title or Bill To within reach: the top lines are not a letterhead.
			break
		seller.append(line)
	if not seller_done:
		seller = []
	buyer: list[str] = []
	for index, line in enumerate(lines):
		mark = _BUYER_MARK_RE.match(line)
		if not mark:
			continue
		rest = line[mark.end() :].strip(" :")
		if rest:
			buyer.append(rest)
		for follow in lines[index + 1 :]:
			if (
				not follow
				or len(buyer) >= _BUYER_BLOCK
				or _DOC_TITLE_RE.match(follow)
				or _TABLE_HEAD_RE.search(follow)
			):
				break
			buyer.append(follow)
		break
	return seller, buyer


def _from_block(block: list[str]) -> PrintedParty:
	if not block:
		return PrintedParty()
	name = block[0]
	tax_id = phone = email = ""
	address: list[str] = []
	for line in block[1:]:
		trn = _TRN_RE.search(line)
		if trn:
			tax_id = tax_id or clean_trn(trn.group(1))
			continue
		tel = _PHONE_LINE_RE.search(line)
		if tel:
			phone = phone or first_phone(tel.group(1))
			continue
		mail = _EMAIL_RE.search(line)
		if mail and len(line) < 60:
			email = email or mail.group(0)
			continue
		if _ADDRESS_WORD_RE.search(line) or emirate_in(line) or re.search(r"\d", line):
			address.append(line)
	line1, line2, city, emirate = split_address(address) if address else ("", "", "", "")
	return PrintedParty(
		name=name,
		tax_id=tax_id,
		address_line1=line1,
		address_line2=line2,
		city=city,
		emirate=emirate,
		phone=phone,
		email=email,
	)


def _merge(primary: PrintedParty, fallback: PrintedParty) -> PrintedParty:
	"""Header values win. Printed text fills what the header lacks."""
	if fallback.name and primary.name and not same_name(primary.name, fallback.name):
		# Different party: only the name from the header is trusted.
		return primary
	values = {
		key: getattr(primary, key) or getattr(fallback, key) for key in PrintedParty.__dataclass_fields__
	}
	if primary.address_line1:
		for key in ("address_line1", "address_line2", "city", "emirate"):
			values[key] = getattr(primary, key) or (
				getattr(fallback, key) if key in ("city", "emirate") else ""
			)
	return PrintedParty(**values)


def printed_parties(header: dict[str, Any], body: str | None) -> dict[str, PrintedParty]:
	"""Seller and buyer as printed, each with only its own details."""
	seller_block, buyer_block = _blocks(body or "")
	seller = _merge(_from_header(header, seller=True), _from_block(seller_block))
	buyer = _merge(_from_header(header, seller=False), _from_block(buyer_block))
	if _WALK_IN_RE.match(buyer.name):
		buyer = PrintedParty()
	generic_trn = clean_trn(header.get("tax_id") or header.get("trn"))
	if generic_trn and generic_trn not in (seller.tax_id, buyer.tax_id) and not seller.tax_id:
		# A lone tax_id on the header is the issuer's: invoices print the seller TRN first.
		seller = replace(seller, tax_id=generic_trn)
	return {SELLER: seller, BUYER: buyer}


def is_own(party: PrintedParty, own_names: list[str], own_trns: list[str]) -> bool:
	if not party.name and not party.tax_id:
		return False
	if party.tax_id and party.tax_id in {clean_trn(t) for t in own_trns if t}:
		return True
	return any(same_name(party.name, own) for own in own_names if own)


def counterparty(
	purchase: bool,
	parties: dict[str, PrintedParty],
	own_names: list[str],
	own_trns: list[str],
) -> tuple[str, PrintedParty] | None:
	"""(role, party) the invoice is with, or None when only our own company is printed."""
	seller = parties.get(SELLER) or PrintedParty()
	buyer = parties.get(BUYER) or PrintedParty()
	order = (SELLER, BUYER) if purchase else (BUYER, SELLER)
	for role in order:
		party = seller if role == SELLER else buyer
		if party.name and not is_own(party, own_names, own_trns):
			return role, party
	return None
