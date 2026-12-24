"""Regenerate the included, original reading sample with ReportLab."""
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import simpleSplit

c=Canvas('public/sample.pdf', pagesize=(612,792), pageCompression=1, invariant=1)
c.setTitle('The Cultural Evolution of Humpback Whale Song')
c.setAuthor('Folio')
def write(x,y,s,font='Times-Roman',size=13):
    c.setFillColorRGB(.08,.16,.21)
    c.setFont(font,size)
    c.drawString(x,y,s)
def start(n):
    global y
    write(66,750,'FOLIO    /    MARINE BIOLOGY                                          SAMPLE PAPER', 'Helvetica-Bold',10)
    write(300,32,str(n))
    y=705
def heading(s):
    global y
    y-=8
    write(66,y,s,'Times-Bold',18)
    y-=26
def paragraph(s,font='Times-Roman',size=13):
    global y
    for line in simpleSplit(s,font,size,480):
        write(66,y,line,font,size)
        y-=18
    y-=12
    assert y>22, y

start(1)
write(66,696,'The Cultural Evolution of','Times-Bold',31)
write(66,660,'Humpback Whale Song','Times-Bold',31)
write(66,625,'Folio Research Notes     /     A short review','Helvetica',12)
c.drawImage('public/whale.png',66,444,480,160,preserveAspectRatio=True,anchor='c')
y=418
heading('Abstract')
paragraph('Humpback whales share a song that changes over time. Across the South Pacific, entire populations of singers have been heard adopting a new song from their neighbors [1]. This review examines how researchers trace the movement of a song across an ocean and what a rare recording of a whale singing two songs can tell us about learning.')
heading('Introduction')
paragraph('Imagine listening to an orchestra in which every musician plays the same tune, but nobody has a written score. Come back a year later and the tune has changed. The puzzle is how the musicians manage to stay together.')
paragraph('For researchers listening to male humpback whales, the puzzle has a geographic dimension. Singers separated by thousands of kilometers can share parts of a song. The differences between their performances carry clues about where each new version began.')
c.showPage()
start(2)
heading('Song structure')
paragraph('A single sound, such as a moan or a short rising squeak, is called a unit. Several units in a particular order form a phrase. A singer repeats a phrase many times before switching to another pattern. A run of similar phrases is called a theme.')
paragraph('A song is a sequence of these themes. The sequence gives researchers a way to recognize the same song even when two singers differ in the length of a note or the number of times they repeat a phrase.')
for j in range(3):
    for i in range(4):
        x=90+j*150+i*28
        c.setStrokeColorRGB(.07,.46,.45)
        c.setLineWidth(2)
        c.bezier(x,y-20,x+5,y+15,x+14,y-35,x+20,y-5)
y-=45
paragraph('Figure 1. A repeated song phrase. The curves illustrate a sequence of four units repeated three times.','Times-Italic',11)
heading('Cultural transmission')
paragraph('To track change, scientists compare recordings from different sites over many years. In one study, researchers found that successive song types repeatedly traveled eastward through the western and central South Pacific over eleven years [1].')
paragraph('The timing matters. If two populations first use a song in different years, the earlier recording suggests a possible source for the later performance. A series of such observations can reveal a direction of travel that no single recording could establish.')
paragraph('Sometimes small alterations accumulate from one season to the next. At other times the resident song is replaced so extensively that researchers describe the event as a song revolution. A change on this scale offers an unusual opportunity to observe the learning process.')
c.showPage()
start(3)
heading('Discussion')
paragraph('An especially revealing performance is a hybrid song. In rare recordings, a singer moves between the old and new material. Some singers insert an entire new theme. Others make the transition within a phrase, combining sounds from the two versions [2].')
paragraph('Consider what an observer would miss by recording only the beginning and end of a transition. The old song would appear to vanish overnight. A recording made during the transition can capture a singer working with both sets of material in a single performance.')
paragraph('There are limits to what a recording can establish. A microphone captures the sound made by the singer. It cannot tell us which other whales the singer heard before the recording began, or whether a particular encounter prompted the change.')
heading('Conclusion')
paragraph('A whale song has two histories. One unfolds over minutes, as the singer moves from one theme to the next. The other unfolds over years, as a pattern passes between populations. Listening at both scales makes it possible to follow a shared tradition as it changes.')
heading('References')
paragraph('[1] Garland et al. (2011). Dynamic horizontal cultural transmission of humpback whale song at the ocean basin scale. Current Biology. https://www.sciencedirect.com/science/article/pii/S0960982211002910',size=11)
paragraph('[2] Garland et al. (2017). Song hybridization events during revolutionary song change provide insights into cultural transmission in humpback whales. PNAS. https://pmc.ncbi.nlm.nih.gov/articles/PMC5543391/',size=11)
c.save()
