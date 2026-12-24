"""Generate a small original PDF to exercise import and sync. Requires ReportLab."""
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.utils import simpleSplit
doc = canvas.Canvas(str(Path(__file__).with_name('Test-paper.pdf')), pagesize=(612,792), invariant=1)
doc.setTitle('Recognizing Patterns in a Test Collection')
doc.setAuthor('Folio')
doc.setFont("Times-Bold",22)
doc.drawString(60,730,'Recognizing Patterns in a Test Collection')
y = 680
for heading, body in [
    ('Abstract', 'We describe a small example for checking the way a paper moves between two readers. Every observation here is fictional.'),
    ('Introduction', 'Suppose a researcher needs to group photos by the shapes of objects. The model uses a few example images [1].'),
    ('Methods', 'We reserve one set for comparing the models. We also keep a separate record of the order of the images.'),
    ('Results', 'Deeper neural networks are one option in this example. A simpler model also separates objects in a carefully chosen set.'),
    ('Discussion', 'The label attached to a particular object can change with the angle of the camera. This makes comparison difficult.'),
    ('Conclusion', 'An example with a small set of images can help a reader try the controls. These statements are for testing only.'),
    ('References', '[1] Fictional paper for a software test.'),
]:
    doc.setFont('Times-Bold',16)
    doc.drawString(60, y, heading)
    y -= 24
    doc.setFont('Times-Roman',13)
    for line in simpleSplit(body, 'Times-Roman',13,485):
        doc.drawString(60, y, line)
        y -= 17
    y -= 21
doc.save()
