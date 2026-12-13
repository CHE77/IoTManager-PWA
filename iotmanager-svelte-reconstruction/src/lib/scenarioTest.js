// First physical scenario acceptance test. Not a general IoTManager parser.
export const TEST_SCENARIO='if vbtn34 == 1 then vout43 = 123 else vout43 = 45';
export const isBlankScenario=s=>typeof s==='string'&&/^[ \t\r\n]*$/.test(s);
export const isTestScenario=s=>typeof s==='string'&&s.trim()===TEST_SCENARIO&&/^[\x20-\x7e\t\r\n]+$/.test(s);
export function validateTestScenario(model){
 if(isBlankScenario(model?.scenario))return;
 if(!isTestScenario(model?.scenario))throw Error('Разрешён только тестовый сценарий vbtn34 → vout43.');
 const rows=model.config;
 if(!Array.isArray(rows)||rows.length!==3||new Set(rows.map(x=>x.id)).size!==3||rows.some(x=>Number(x.global)!==0))throw Error('Для сценария нужны три исходных локальных элемента без дополнений.');
 const b=rows.find(x=>x.id==='vbtn34'),v=rows.find(x=>x.id==='vout43'),r=rows.find(x=>x.id==='runtime1873');
 if(b?.subtype!=='VButton'||b.type!=='Reading'||b.widget!=='toggle'||Number(b.needSave)!==0||Number(b.int)!==0||v?.subtype!=='Variable'||v.type!=='Reading'||v.widget!=='anydataDef'||Number(v.needSave)!==0||Number(v.int)!==0||v.map!=='1024,1024,1,100'||Number(v.plus)!==0||Number(v.multiply)!==1||Number(v.round)!==0||r?.subtype!=='Runtime'||r.type!=='Writing'||r.target!=='rel4')throw Error('Параметры виртуальных элементов не соответствуют проверенной конфигурации.');
}
