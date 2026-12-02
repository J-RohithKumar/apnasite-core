# GST and invoice rules

> This is engineering documentation, not tax advice. Every tenant must have
> their GSTIN, place of supply and invoice format reviewed by their CA.

## Representation

| Concept | Storage | Example |
|---|---|---|
| Money | `bigint` paise | `₹249.50` → `24950` |
| GST rate | `integer` basis points | `18%` → `1800` |
| Cess | `integer` basis points | `12%` → `1200` |
| HSN/SAC | `text(8)` | `996331` (restaurant service) |
| GSTIN | `text(15)` + regex check | `29ABCDE1234F1Z5` |

## Inclusive vs exclusive

`catalog_items.price_includes_tax` is per item. Menu prices in India are
usually inclusive; B2B or export lines may be exclusive. Both can coexist in
one order.

**Inclusive line**

```
taxable = round(gross × 10000 / (10000 + rate + cess))
cess    = round(taxable × cess / 10000)
gst     = gross − taxable − cess        // remainder stays with tax, never lost
total   = gross
```

**Exclusive line**

```
taxable = gross
cess    = round(gross × cess / 10000)
gst     = round(gross × rate / 10000)
total   = gross + gst + cess
```

**Intra-state** splits GST into CGST and SGST. CGST is `floor(gst / 2)` and
SGST takes the remainder, so odd paise never vanish:

```
cgst = gst / 2          (integer division)
sgst = gst − cgst
```

**Inter-state** puts the whole amount in IGST. The decision compares the
supplier's GST state code (`outlets.state_code`) with
`orders.place_of_supply_state`.

The SQL implementation is `app.split_line_tax()`; the TypeScript mirror is
`splitLineTax()` in `@apnasite-studio/commerce-core/shared`. They must stay
bit-identical: amounts are integers, and both use round-half-up on positive
values. A CI check should compare the two on a table of fixtures.

## Section 9(5) aggregator orders

For `zomato` and `swiggy`, the e-commerce operator is liable to pay GST on the
restaurant service. The merchant must **not** charge GST to the customer on
those orders.

- `orders.gst_liability = 'aggregator_section_9_5'`
- tax columns are zero
- `taxable_paise` still records the full value, so revenue is not understated
- `aggregator_gstin` and `aggregator_order_ref` are stored for reconciliation
- the settlement CSV parser keeps commission and "GST on commission" separate
  from the food value

A check constraint enforces that only `zomato`/`swiggy` can be aggregator
orders and only `website`/`walk_in_pos` can be merchant-liable.

## Invoice numbering

Format: `INV-{FY_START_YEAR}-{0000}` → `INV-2026-0001`.

- FY runs April–March by default (`outlets.fiscal_year_start_month = 4`).
- The counter resets per outlet, per document type, per FY.
- `sequence_no` is also stored, so sorting does not depend on string parsing.
- A credit note gets its own series: `CN-2026-0001`.

**Why not a `SEQUENCE`?** `nextval()` is outside transaction control. If the
invoice insert fails after `nextval()`, the number is consumed and the series
has a gap. Tax auditors treat unexplained gaps as a defect. The allocator uses
a counter row:

```sql
insert into app.document_counters(outlet_id, doc_type, fiscal_year, last_number)
values (p_outlet, p_doc_type, p_fiscal_year, 1)
on conflict (outlet_id, doc_type, fiscal_year)
do update set last_number = app.document_counters.last_number + 1
returning last_number;
```

The `ON CONFLICT DO UPDATE` takes a row lock, serialising concurrent tills. The
update rolls back with the invoice, so the series stays gapless. A `SEQUENCE`
is still used for non-fiscal draft references (`orders.order_number` identity),
where a gap is harmless.

## Immutability

Once `invoices.status = 'finalized'`:

- `BEFORE UPDATE OR DELETE` raises `23514`.
- The only correction path is `issue_credit_note(invoice_id, reason)`.
- Credit notes are themselves append-only.
- E-invoice IRN/QR data lives in a separate `einvoice_records` table so adding
  it later does not mutate the invoice row.

## Round-off

`outlets.round_off_enabled` rounds the payable total to the nearest rupee
(`(total + 50) / 100 * 100`). The difference is stored in `round_off_paise` and
printed on the invoice. Tax is computed before round-off; the round-off is not
a taxable supply.
