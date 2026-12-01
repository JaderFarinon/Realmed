import json
import sys
from pathlib import Path
import xml.etree.ElementTree as ET

out=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parent.parent/'deliverables/whatsapp/padrao-2026-11-26'
model=json.loads((out/'modelo-completo.json').read_text(encoding='utf-8'))
root=ET.parse(out/'Realmed.drawio').getroot()
diagrams={d.get('id'):d for d in root.findall('diagram')}
assert len(diagrams)==len(model['pages'])+1
arrows=returns=decisions=0
for p in model['pages']:
    cells={c.get('id'):c for c in diagrams[p['id']].iter('mxCell')}
    if p.get('continuous'):
        assert len(p['direct'])==len(p['edges'])
        assert not any('ellipse;' in c.get('style','') for c in cells.values()),p['id']+' reference circle remains'
    for n in p['nodes']:
        cell=cells[n['id']]
        style=cell.get('style','')
        if n['kind']=='decision':
            assert style.startswith('rhombus;'),n['id']
            decisions+=1
        elif n['kind']=='message':assert 'shape=parallelogram;' in style,n['id']
        elif n['kind'] in ['start','end']:assert 'arcSize=50;' in style,n['id']
        elif n['kind']=='jump':assert style.startswith('ellipse;'),n['id']
        if n.get('go'):assert cell.get('link')=='data:page/id,'+n['go'][0]
        note=cells[n['id']+'-api'].get('value','')
        assert all(''.join(api.split()) in ''.join(note.split()) for api in n['calls']),n['id']
        if n.get('gap'):assert 'PENDÊNCIA' in note,n['id']
    for e in p['edges']:
        if e['id'] in cells:
            cell=cells[e['id']]
            assert cell.get('source')==e['source'] and cell.get('target')==e['target']
            if e['label']:assert e['id']+'-label' in cells,e['id']
            arrows+=1
        else:
            assert not p.get('continuous'),e['id']+' missing direct arrow'
            return_id=e['source']+'-return-'+e['id']
            assert cells[return_id].get('value')==e['target']
            assert cells[return_id+'-wire'].get('source')==e['source']
            assert cells[e['target']+'-entry'].get('value')==e['target']
            assert cells[e['target']+'-entry-wire'].get('target')==e['target']
            returns+=1
    for c in cells.values():
        if c.get('edge')=='1':
            assert c.get('source') in cells and c.get('target') in cells,c.get('id')
print(json.dumps({'editablePages':len(diagrams),'nativeDecisions':decisions,'directArrows':arrows,'pairedConnectors':returns,'allTransitionsRepresented':arrows+returns,'danglingArrows':0,'missingApiCards':0}))
