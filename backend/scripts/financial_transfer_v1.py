"""Report parsing, calculations and export adapted from the original stenci_relatorios.py.
Business rules and layout come from the legacy script matched by the n8n manifest.
The Realmed connector owns all network calls. This worker only handles bytes and data.
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
import sys
import unicodedata
import zipfile
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from difflib import SequenceMatcher
from io import BytesIO
from pathlib import Path
from typing import Any

import defusedxml
from openpyxl import Workbook, load_workbook
from openpyxl.drawing.image import Image as WorksheetImage
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

REALMED_LOGO = Path(__file__).resolve().parents[2] / "frontend" / "public" / "images" / "logo" / "realmed-oficial.png"

MAX_ROWS = 25000
MAX_UNCOMPRESSED = 100 * 1024 * 1024

KEEP_COLUMNS = [
    "Convênio", "Data atendimento", "Paciente", "Código", "Procedimento",
    "Valor convênio R$", "Valor bruto R$", "Valor líquido R$",
    "Recebido através", "Regra executante", "Instituição R$",
    "Acerto executante R$",
]

MONEY_COLUMNS = {
    "Valor convênio R$", "Valor bruto R$", "Valor líquido R$",
    "Instituição R$", "Acerto executante R$", "Valor a pagar R$",
    "Valor cadastrado R$", "Diferença valor R$", "Valor calculado original R$",
}

CENT = Decimal("0.01")
MONEY_TOLERANCE = Decimal("0.01")

@dataclass
class ProcessResult:
    source_name: str
    title: str
    period_text: str
    rows_original: int
    rows_unique: int
    duplicates_removed: int
    rows: list[dict[str, Any]]
    errors: list[dict[str, Any]]
    alerts: list[dict[str, Any]]


def normalize_text(value: Any) -> str:
    text = "" if value is None else str(value)
    text = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = text.casefold().strip()
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def normalize_code(value: Any) -> str:
    return re.sub(r"\D", "", "" if value is None else str(value))


def to_decimal(value: Any) -> Decimal:
    if value is None or value == "":
        return Decimal("0")
    if isinstance(value, Decimal):
        return value
    if isinstance(value, (int, float)):
        return Decimal(str(value))
    text = str(value).strip().replace("R$", "").replace("%", "").strip()
    if "," in text and "." in text:
        text = text.replace(".", "").replace(",", ".")
    elif "," in text:
        text = text.replace(",", ".")
    text = re.sub(r"[^0-9.\-]", "", text)
    try:
        return Decimal(text or "0")
    except InvalidOperation as exc:
        raise ValueError(f"Valor numérico inválido: {value!r}") from exc


def money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def same_money(a: Decimal, b: Decimal) -> bool:
    return abs(a - b) <= MONEY_TOLERANCE


def parse_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime.combine(value, datetime.min.time())
    if not value:
        return None
    text = str(value).strip()
    for fmt in (
        "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S", "%d/%m/%Y",
    ):
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            continue
    return None


def duplicate_key(row: dict[str, Any]) -> tuple[Any, ...]:
    values: list[Any] = []
    for column in KEEP_COLUMNS:
        value = row.get(column)
        if column == "Data atendimento":
            dt = parse_datetime(value)
            values.append(dt.isoformat(timespec="seconds") if dt else str(value))
        elif column in MONEY_COLUMNS:
            values.append(str(money(to_decimal(value))))
        else:
            values.append(str(value).strip() if value is not None else "")
    return tuple(values)


def parse_rule(value: Any) -> tuple[str, Decimal]:
    text = "" if value is None else str(value).strip()
    number = to_decimal(text)
    if "%" in text:
        return "percent", number
    if "r$" in text.casefold() or text.casefold().endswith("rs"):
        return "value", number
    raise ValueError(f"Regra não reconhecida: {value!r}")


def insurance_similarity(report_name: str, table_name: str) -> float:
    a = normalize_text(report_name)
    b = normalize_text(table_name)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    if a in b or b in a:
        return 0.95
    return SequenceMatcher(None, a, b).ratio()


def find_price_table(
    tables_by_code: dict,
    code: Any,
    insurance: Any,
    service_date: datetime | None,
) -> tuple[dict[str, Any] | None, str]:
    tables = tables_by_code.get(normalize_code(code), [])
    if not tables:
        return None, "Serviço/tabela não encontrado pelo código"

    dated: list[dict[str, Any]] = []
    for table in tables:
        start = parse_datetime(table.get("startDate"))
        end = parse_datetime(table.get("endDate"))
        if service_date:
            if start and service_date.date() < start.date():
                continue
            if end and service_date.date() > end.date():
                continue
        dated.append(table)

    candidates = dated or tables
    scored = sorted(
        (
            (insurance_similarity(str(insurance), str(item.get("name", ""))), item)
            for item in candidates
        ),
        key=lambda pair: pair[0],
        reverse=True,
    )
    if not scored or scored[0][0] < 0.72:
        return None, "Tabela do convênio não encontrada com confiança suficiente"
    if len(scored) > 1 and abs(scored[0][0] - scored[1][0]) < 0.03:
        return None, "Mais de uma tabela de convênio semelhante foi encontrada"
    return scored[0][1], ""


def workbook_bytes(encoded: str) -> BytesIO:
    source = BytesIO(base64.b64decode(encoded, validate=True))
    output = BytesIO()
    with zipfile.ZipFile(source) as archive:
        entries = archive.infolist()
        if len(entries) > 1200 or sum(entry.file_size for entry in entries) > MAX_UNCOMPRESSED:
            raise ValueError("Relatório acima do limite de processamento")
        with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as sanitized:
            for entry in entries:
                data = archive.read(entry)
                if entry.filename.endswith(".xml"):
                    data = re.sub(rb"<v>(?:NaN|nan|Infinity|-Infinity)</v>", b"", data)
                sanitized.writestr(entry.filename, data)
    output.seek(0)
    return output


def read_report(encoded: str) -> tuple[str, str, list[dict[str, Any]]]:
    wb = None
    try:
        wb = load_workbook(workbook_bytes(encoded), data_only=True, read_only=True, keep_links=False)
        ws = wb["contas"] if "contas" in wb.sheetnames else wb[wb.sheetnames[0]]

        iterator = ws.iter_rows(max_col=256, values_only=True)
        first_row = next(iterator, ())
        second_row = next(iterator, ())
        next(iterator, ())  # linha vazia
        header_row = next(iterator, ())

        title = str((first_row[0] if first_row else None) or "Demonstrativo de faturamento")
        period_text = str((second_row[0] if second_row else None) or "")
        header_map = {
            str(value).strip(): idx
            for idx, value in enumerate(header_row)
            if value not in (None, "")
        }
        missing = [column for column in KEEP_COLUMNS if column not in header_map]
        if missing:
            raise RuntimeError(f"Colunas obrigatórias não encontradas: {missing}")

        rows: list[dict[str, Any]] = []
        for index, values in enumerate(iterator, 1):
            if index > MAX_ROWS:
                raise ValueError("Relatório acima do limite de linhas")
            row = {
                column: values[header_map[column]] if header_map[column] < len(values) else None
                for column in KEEP_COLUMNS
            }
            if normalize_text(row.get("Convênio")) == "total":
                continue
            if not row.get("Data atendimento") or not row.get("Paciente") or not row.get("Código"):
                continue
            rows.append(row)
        return title, period_text, rows
    finally:
        if wb is not None:
            wb.close()


def process_report(title, period_text, source_rows, tables_by_code) -> ProcessResult:

    unique_rows: list[dict[str, Any]] = []
    seen: set[tuple[Any, ...]] = set()
    for row in source_rows:
        key = duplicate_key(row)
        if key not in seen:
            seen.add(key)
            unique_rows.append(row)

    processed: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    alerts: list[dict[str, Any]] = []

    for number, original in enumerate(unique_rows, start=1):
        row = dict(original)
        error_reasons: list[str] = []
        alert_reasons: list[str] = []
        value_convenio = money(to_decimal(row["Valor convênio R$"]))
        acerto_original = money(to_decimal(row["Acerto executante R$"]))

        rule_type = ""
        rule_value = Decimal("0")
        calculated = Decimal("0")
        rule_percent: Decimal | None = None
        try:
            rule_type, rule_value = parse_rule(row["Regra executante"])
            if rule_type == "value":
                calculated = money(rule_value)
                if value_convenio != 0:
                    rule_percent = (calculated / value_convenio * Decimal("100"))
            else:
                rule_percent = rule_value
                if value_convenio == 0:
                    error_reasons.append("Valor Convênio zerado para regra percentual")
                calculated = money(value_convenio * rule_value / Decimal("100"))
                if rule_value not in {Decimal("30"), Decimal("40")}:
                    error_reasons.append("Regra percentual diferente de 30% ou 40%")
        except ValueError as exc:
            error_reasons.append(str(exc))

        if not same_money(acerto_original, calculated):
            error_reasons.append("Acerto Executante diferente do valor calculado")

        row["Tipo da regra"] = "Valor fixo" if rule_type == "value" else (
            "Percentual" if rule_type == "percent" else "Não reconhecida"
        )
        row["Percentual da regra"] = (
            float(rule_percent / Decimal("100")) if rule_percent is not None else None
        )
        row["Valor a pagar R$"] = float(calculated)
        row["Conferência do acerto"] = "ERRO" if error_reasons else "OK"
        row["Motivos do erro"] = "; ".join(error_reasons)
        processed.append(row)

        if error_reasons:
            errors.append({
                "Linha processada": number,
                **row,
                "Acerto original R$": float(acerto_original),
                "Diferença do acerto R$": float(money(acerto_original - calculated)),
            })

        if tables_by_code is not None:
            service_dt = parse_datetime(row["Data atendimento"])
            table, problem = find_price_table(
                tables_by_code, row["Código"], row["Convênio"], service_dt
            )
            if table is None:
                alert_reasons.append(problem)
                alerts.append({
                    "Linha processada": number,
                    **{column: row.get(column) for column in KEEP_COLUMNS},
                    "Valor cadastrado R$": None,
                    "Diferença valor R$": None,
                    "Tabela encontrada": "",
                    "Início vigência": "",
                    "Fim vigência": "",
                    "Motivo do alerta": "; ".join(alert_reasons),
                })
            else:
                definition = table.get("definition") or {}
                registered = money(to_decimal(definition.get("insuranceValue")))
                if not same_money(value_convenio, registered):
                    alerts.append({
                        "Linha processada": number,
                        **{column: row.get(column) for column in KEEP_COLUMNS},
                        "Valor cadastrado R$": float(registered),
                        "Diferença valor R$": float(money(value_convenio - registered)),
                        "Tabela encontrada": table.get("name", ""),
                        "Início vigência": table.get("startDate", ""),
                        "Fim vigência": table.get("endDate", ""),
                        "Motivo do alerta": "Valor Convênio diferente do valor cadastrado",
                    })

    return ProcessResult(
        source_name="Demonstrativo Stenci",
        title=title,
        period_text=period_text,
        rows_original=len(source_rows),
        rows_unique=len(unique_rows),
        duplicates_removed=len(source_rows) - len(unique_rows),
        rows=processed,
        errors=errors,
        alerts=alerts,
    )

HEADER_FILL = PatternFill("solid", fgColor="1F4E78")
ERROR_FILL = PatternFill("solid", fgColor="F4CCCC")
ALERT_FILL = PatternFill("solid", fgColor="FFF2CC")
OK_FILL = PatternFill("solid", fgColor="D9EAD3")
WHITE_FONT = Font(color="FFFFFF", bold=True)
THIN_GRAY = Side(style="thin", color="D9E2F3")


def write_table(ws, headers: list[str], rows: list[dict[str, Any]], start_row: int = 4) -> None:
    for col, header in enumerate(headers, start=1):
        cell = ws.cell(start_row, col, header)
        cell.fill = HEADER_FILL
        cell.font = WHITE_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = Border(bottom=THIN_GRAY)

    for r, row in enumerate(rows, start=start_row + 1):
        for c, header in enumerate(headers, start=1):
            value = row.get(header)
            cell = ws.cell(r, c, value)
            if isinstance(value, str):
                cell.data_type = "s"
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            if header in MONEY_COLUMNS or header in {
                "Acerto original R$", "Diferença do acerto R$"
            }:
                cell.number_format = 'R$ #,##0.00'
            elif header == "Percentual da regra":
                cell.number_format = "0.00%"
            elif header == "Data atendimento" and isinstance(value, datetime):
                cell.number_format = "dd/mm/yyyy hh:mm:ss"
        status = row.get("Conferência do acerto")
        if "Conferência do acerto" not in headers:
            continue
        if status == "ERRO":
            ws.cell(r, headers.index("Conferência do acerto") + 1).fill = ERROR_FILL
        elif status == "OK":
            ws.cell(r, headers.index("Conferência do acerto") + 1).fill = OK_FILL

    ws.auto_filter.ref = f"A{start_row}:{get_column_letter(len(headers))}{max(start_row, start_row + len(rows))}"
    ws.freeze_panes = f"A{start_row + 1}"
    for idx, header in enumerate(headers, start=1):
        width = 16
        if header in {"Paciente", "Procedimento", "Motivos do erro", "Motivo do alerta"}:
            width = 34
        elif header in {"Convênio", "Regra executante", "Tabela encontrada"}:
            width = 25
        elif header == "Data atendimento":
            width = 21
        ws.column_dimensions[get_column_letter(idx)].width = width



def combine_results(others: ProcessResult, unimed: ProcessResult) -> list[dict[str, Any]]:
    rows = []
    for group, result in (("Outros convênios", others), ("Unimed", unimed)):
        for row in result.rows:
            item = dict(row)
            item["Grupo"] = group
            rows.append(item)
    rows.sort(key=lambda row: (
        parse_datetime(row.get("Data atendimento")) or datetime.min,
        normalize_text(row.get("Paciente")),
        normalize_code(row.get("Código")),
    ))
    return rows


def save_professional_excel(
    professional_name: str,
    others: ProcessResult,
    unimed: ProcessResult,
    destination: BytesIO,
    run_label: str | None = None,
) -> BytesIO:
    wb = Workbook()
    wb.remove(wb.active)

    main_headers = KEEP_COLUMNS + [
        "Tipo da regra", "Percentual da regra", "Valor a pagar R$",
        "Conferência do acerto", "Motivos do erro", "Valor calculado original R$", "Ajuste no Realmed",
    ]

    for sheet_name, result in (("Outros convênios", others), ("Unimed", unimed)):
        ws = wb.create_sheet(sheet_name)
        ws.cell(1, 1, f"Repasse - {professional_name}").font = Font(size=16, bold=True)
        ws.cell(2, 1, result.period_text).font = Font(italic=True)
        write_table(ws, main_headers, result.rows)

    all_errors = []
    all_alerts = []
    for group, result in (("Outros convênios", others), ("Unimed", unimed)):
        for row in result.errors:
            all_errors.append({"Grupo": group, **row})
        for row in result.alerts:
            all_alerts.append({"Grupo": group, **row})

    error_headers = list(all_errors[0].keys()) if all_errors else [
        "Grupo", "Linha processada", *main_headers,
        "Acerto original R$", "Diferença do acerto R$",
    ]
    ws_errors = wb.create_sheet("Erros")
    ws_errors.cell(1, 1, f"Erros - {professional_name}").font = Font(size=16, bold=True)
    write_table(ws_errors, error_headers, all_errors)

    alert_headers = list(all_alerts[0].keys()) if all_alerts else [
        "Grupo", "Linha processada", *KEEP_COLUMNS, "Valor cadastrado R$",
        "Diferença valor R$", "Tabela encontrada", "Início vigência",
        "Fim vigência", "Motivo do alerta",
    ]
    ws_alerts = wb.create_sheet("Alertas")
    ws_alerts.cell(1, 1, f"Alertas - {professional_name}").font = Font(size=16, bold=True)
    write_table(ws_alerts, alert_headers, all_alerts)

    all_rows = combine_results(others, unimed)
    total_value = sum((to_decimal(row.get("Valor a pagar R$")) for row in all_rows), Decimal("0"))
    ws_summary = wb.create_sheet("Resumo", 0)
    ws_summary["A1"] = "Resumo do repasse"
    ws_summary["A1"].font = Font(size=16, bold=True)
    if run_label:
        ws_summary["A2"] = f"Identificação: {run_label}"
    summary = [
        ("Profissional", professional_name),
        ("Período - Outros convênios", others.period_text),
        ("Período - Unimed", unimed.period_text),
        ("Quantidade de itens", len(all_rows)),
        ("Valor total a pagar", float(money(total_value))),
        ("Duplicatas removidas", others.duplicates_removed + unimed.duplicates_removed),
        ("Erros", len(all_errors)),
        ("Alertas", len(all_alerts)),
    ]
    for row_num, (label, value) in enumerate(summary, start=3):
        ws_summary.cell(row_num, 1, label).font = Font(bold=True)
        cell = ws_summary.cell(row_num, 2, value)
        if label == "Valor total a pagar":
            cell.number_format = 'R$ #,##0.00'
    ws_summary.column_dimensions["A"].width = 34
    ws_summary.column_dimensions["B"].width = 55

    for sheet in wb:
        logo = WorksheetImage(str(REALMED_LOGO))
        logo.height = round(logo.height * 144 / logo.width)
        logo.width = 144
        sheet.add_image(logo, "C1" if sheet == ws_summary else "G1")

    wb.save(destination)
    return destination


def brl(value: Any) -> str:
    amount = money(to_decimal(value))
    raw = f"{amount:,.2f}"
    return "R$ " + raw.replace(",", "X").replace(".", ",").replace("X", ".")


def pdf_text(value: Any) -> str:
    import html
    return html.escape("" if value is None else str(value))


def create_professional_pdf(
    professional_name: str,
    others: ProcessResult,
    unimed: ProcessResult,
    destination: BytesIO,
    logo_path: Path | None = None,
    run_label: str | None = None,
) -> BytesIO:
    rows = combine_results(others, unimed)
    total_value = money(sum((to_decimal(row.get("Valor a pagar R$")) for row in rows), Decimal("0")))

    styles = getSampleStyleSheet()
    small = ParagraphStyle(
        "small", parent=styles["BodyText"], fontName="Helvetica",
        fontSize=6.5, leading=8, spaceAfter=0,
    )
    small_center = ParagraphStyle(
        "small_center", parent=small, alignment=TA_CENTER,
    )
    small_right = ParagraphStyle(
        "small_right", parent=small, alignment=TA_RIGHT,
    )
    title_style = ParagraphStyle(
        "title", parent=styles["Title"], fontName="Helvetica-Bold",
        fontSize=15, leading=18, textColor=colors.HexColor("#17365D"),
        alignment=TA_CENTER,
    )
    subtitle = ParagraphStyle(
        "subtitle", parent=styles["BodyText"], fontSize=8.5, leading=11,
        alignment=TA_CENTER, textColor=colors.HexColor("#444444"),
    )

    doc = SimpleDocTemplate(
        destination, pagesize=landscape(A4),
        rightMargin=10 * mm, leftMargin=10 * mm,
        topMargin=10 * mm, bottomMargin=13 * mm,
        title=f"Repasse - {professional_name}", author="Realmed",
    )

    story = []
    header_parts = []
    if logo_path and logo_path.exists():
        logo = Image(str(logo_path), width=34 * mm, height=14 * mm, kind="proportional")
        header_parts.append(logo)
    else:
        header_parts.append(Paragraph("<b>REALMED</b>", title_style))
    header_parts.append(Paragraph(
        f"<b>RELATÓRIO DE REPASSE</b><br/><font size='11'>{pdf_text(professional_name)}</font>",
        title_style,
    ))
    header = Table([header_parts], colWidths=[42 * mm, 220 * mm] if len(header_parts) == 2 else [262 * mm])
    header.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ALIGN", (1, 0), (1, 0), "CENTER"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(header)
    if run_label:
        story.append(Paragraph(pdf_text(run_label), subtitle))
    story.append(Paragraph(
        f"Outros convênios: {pdf_text(others.period_text)} &nbsp;&nbsp; | &nbsp;&nbsp; "
        f"Unimed: {pdf_text(unimed.period_text)}",
        subtitle,
    ))
    story.append(Spacer(1, 4 * mm))

    headers = [
        "Convênio", "Data atendimento", "Paciente", "Código",
        "Procedimento", "Valor a pagar R$",
    ]
    data = [[Paragraph(f"<font color='white'><b>{h}</b></font>", small_center) for h in headers]]
    for row in rows:
        dt = parse_datetime(row.get("Data atendimento"))
        date_text = dt.strftime("%d/%m/%Y %H:%M:%S") if dt else str(row.get("Data atendimento") or "")
        data.append([
            Paragraph(pdf_text(row.get("Convênio")), small),
            Paragraph(pdf_text(date_text), small_center),
            Paragraph(pdf_text(row.get("Paciente")), small),
            Paragraph(pdf_text(row.get("Código")), small_center),
            Paragraph(pdf_text(row.get("Procedimento")), small),
            Paragraph(pdf_text(brl(row.get("Valor a pagar R$")) + (" *" if row.get("Ajuste no Realmed") else "")), small_right),
        ])

    if not rows:
        data.append([Paragraph("Nenhum item encontrado para o período.", small_center), "", "", "", "", ""])

    table = Table(
        data,
        repeatRows=1,
        colWidths=[42 * mm, 31 * mm, 43 * mm, 24 * mm, 97 * mm, 29 * mm],
        hAlign="LEFT",
    )
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1F4E78")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#B4C7E7")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 3),
        ("RIGHTPADDING", (0, 0), (-1, -1), 3),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F3F6FA")]),
        ("SPAN", (0, 1), (-1, 1)) if not rows else ("LINEBELOW", (0, 0), (-1, 0), 0.6, colors.HexColor("#17365D")),
    ]))
    story.append(table)
    story.append(Spacer(1, 4 * mm))

    totals = Table([
        [Paragraph("<b>Quantidade de itens</b>", small_right), Paragraph(f"<b>{len(rows)}</b>", small_right)],
        [Paragraph("<b>Valor total a pagar</b>", small_right), Paragraph(f"<b>{brl(total_value)}</b>", small_right)],
    ], colWidths=[55 * mm, 35 * mm], hAlign="RIGHT")
    totals.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#D9EAF7")),
        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#1F4E78")),
        ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#B4C7E7")),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(KeepTogether(totals))
    if any(row.get("Ajuste no Realmed") for row in rows):
        story.append(Paragraph("* Valor ajustado no Realmed", small))

    def page_footer(canvas, document):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(colors.HexColor("#666666"))
        canvas.drawString(10 * mm, 6 * mm, "Relatório gerado automaticamente pela Realmed")
        canvas.drawRightString(landscape(A4)[0] - 10 * mm, 6 * mm, f"Página {document.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=page_footer, onLaterPages=page_footer)
    return destination


def json_text(value):
    def encode_date(value):
        if isinstance(value, datetime):
            return value.isoformat(timespec="seconds")
        if isinstance(value, date):
            return datetime.combine(value, datetime.min.time()).isoformat(timespec="seconds")
        raise TypeError("Tipo inesperado no demonstrativo")

    return json.dumps(value, ensure_ascii=False, default=encode_date, allow_nan=False)


def calculate_rows(payload):
    result = process_report(payload["title"], payload["periodText"], payload["rows"], payload["tables"])
    alerts = {entry["Linha processada"]: entry for entry in result.alerts}
    occurrences = {}
    for source in payload["rows"]:
        key = duplicate_key(source)
        occurrences[key] = occurrences.get(key, 0) + 1
    rows = []
    for index, row in enumerate(result.rows, 1):
        raw = {key: row.get(key) for key in KEEP_COLUMNS}
        date_time = parse_datetime(row["Data atendimento"])
        if date_time is None:
            raise ValueError("Data de atendimento inválida no demonstrativo")
        cents = int(money(to_decimal(row["Valor a pagar R$"])) * 100)
        if abs(cents) > 10**12:
            raise ValueError("Valor acima do limite do repasse")
        alert = alerts.get(index)
        if alert:
            alert = {key: value for key, value in alert.items() if key not in KEEP_COLUMNS and key != "Linha processada"}
        key = duplicate_key(raw)
        identity = hashlib.sha256(json_text(key).encode("utf-8")).hexdigest()
        rows.append({
            "id": "v1:" + identity,
            "date": date_time.date().isoformat(),
            "startAt": date_time.isoformat(timespec="seconds"),
            "patient": str(row["Paciente"]),
            "insurance": str(row["Convênio"] or ""),
            "executor": True,
            "receivesIndication": False,
            "amountCents": cents,
            "issues": row["Motivos do erro"].split("; ") if row["Motivos do erro"] else [],
            "procedures": [],
            "legacy": {
                "group": payload["group"],
                "raw": raw,
                "ruleType": row["Tipo da regra"],
                "rulePercent": row["Percentual da regra"],
                "alert": alert,
                "occurrences": occurrences[key],
            },
        })
    return {"rows": rows, "duplicates": result.duplicates_removed}


def export_report(payload):
    groups = {}
    for group in ("other", "unimed"):
        periods = "; ".join(window["text"] for window in payload["coverage"] if window["group"] == group) or "Sem período"
        groups[group] = ProcessResult("", "", periods, 0, 0, 0, [], [], [])
    for item in payload["items"]:
        legacy = item["legacy"]
        result = groups[legacy["group"]]
        row = dict(legacy["raw"])
        row["Data atendimento"] = parse_datetime(item["startAt"])
        adjusted = item.get("hasCalculationAdjustment") or item["amountCents"] != item["originalCents"]
        row.update({
            "Tipo da regra": legacy["ruleType"],
            "Percentual da regra": legacy["rulePercent"],
            "Valor a pagar R$": item["amountCents"] / 100,
            "Conferência do acerto": "ERRO" if item["issues"] else "OK",
            "Motivos do erro": "; ".join(item["issues"]),
            "Valor calculado original R$": item["originalCents"] / 100,
            "Ajuste no Realmed": "Sim" if adjusted else "",
        })
        result.rows.append(row)
        number = len(result.rows)
        if item["issues"]:
            original = money(to_decimal(item.get("sourceRecipient", row["Acerto executante R$"])))
            result.errors.append({
                "Linha processada": number, **row, "Acerto original R$": float(original),
                "Diferença do acerto R$": float(original - Decimal(item["originalCents"]) / 100),
            })
        messages = [alert["message"] for alert in item.get("reviewAlerts", [])]
        if legacy["alert"] or messages:
            alert = legacy["alert"] or {}
            if alert.get("Motivo do alerta"):
                messages.insert(0, alert["Motivo do alerta"])
            result.alerts.append({
                "Linha processada": number, **{key: row.get(key) for key in KEEP_COLUMNS},
                **{key: alert.get(key) for key in ("Valor cadastrado R$", "Diferença valor R$", "Tabela encontrada", "Início vigência", "Fim vigência")},
                "Motivo do alerta": "; ".join(messages),
            })
    for group, result in groups.items():
        result.duplicates_removed = payload["duplicates"].get(group, 0)
    output = BytesIO()
    run_label = payload.get("label") or (f"Repasse #{payload['id']}" if payload.get("id") else None)
    if payload["format"] == "xlsx":
        save_professional_excel(payload["name"], groups["other"], groups["unimed"], output, run_label)
    else:
        create_professional_pdf(payload["name"], groups["other"], groups["unimed"], output, REALMED_LOGO, run_label)
    return output.getvalue()


def main():
    operation = sys.argv[1]
    if operation == "check":
        return
    payload = json.loads(sys.stdin.buffer.read(50 * 1024 * 1024))
    if operation == "parse":
        title, period, rows = read_report(payload["workbook"])
        value = {"title": title, "periodText": period, "rows": rows}
    elif operation == "calculate":
        value = calculate_rows(payload)
    elif operation == "export":
        sys.stdout.buffer.write(export_report(payload))
        return
    else:
        raise ValueError("Invalid operation")
    sys.stdout.buffer.write(json_text(value).encode("utf-8"))


if __name__ == "__main__":
    main()
