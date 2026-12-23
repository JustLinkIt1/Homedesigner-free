"""Generate the practice sheet for the PDF import guide with ReportLab."""
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor

# 60 pt per metre, including the margin. The importer calibrates the full page.
out = Path(__file__).resolve().parents[1] / "public" / "sample-floor-plan.pdf"
c = canvas.Canvas(str(out), pagesize=(720, 540), invariant=1)
c.setTitle("HomeDesigner | Practice floor plan")
c.setAuthor("HomeDesigner")

def label(x, y, text, size, bold=False, align="center"):
    c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
    fn = {"left": c.drawString, "center": c.drawCentredString, "right": c.drawRightString}[align]
    fn(x, y, text)

c.setFillColor(HexColor("#417ac6"))
label(60, 491, "HomeDesigner", 17, True, "left")
label(660, 492, "PRACTICE PLAN     /     01", 10, True, "right")
c.setFillColor(HexColor("#6b819a"))
label(360, 465, "10.0 m", 11, True)
label(240, 278, "Living room", 16, True)
label(240, 256, "6.0 x 6.0 m", 12)
label(540, 368, "Bedroom", 16, True)
label(540, 346, "4.0 x 3.0 m", 12)
label(540, 188, "Study", 16, True)
label(540, 166, "4.0 x 3.0 m", 12)
label(60, 48, "Import at 12 m full page width", 12, True, "left")
label(660, 48, "Dimensions measured between wall centre lines", 10, False, "right")

c.setStrokeColor(HexColor("#121d2b"))
c.setLineWidth(8)
# Door openings are 90 cm wide. Leave the openings clear for the tracer.
c.lines([(56,90,56+94,90),(204,90,664,90),(60,90,60,450),(660,90,660,450),
         (56,450,664,450),(420,90,420,150),(420,204,420,336),
         (420,390,420,450),(420,270,660,270)])
c.showPage()
c.save()
