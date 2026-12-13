import {validateTestScenario} from './scenarioTest.js';
// Deliberately restricted to the user's first hardware acceptance test.
export const TEST_DEVICE='10995488-1458208';
export const TEST_BUTTON='vbtn34';
export function validateVirtualButton(model){
 if(model?.settings?.id!==TEST_DEVICE)throw Error('Испытание разрешено только для проверенного ESP8266');
 const rows=Array.isArray(model.config)?model.config.filter(x=>x?.id===TEST_BUTTON):[];
 if(rows.length!==1||rows[0].subtype!=='VButton'||rows[0].widget!=='toggle'||rows[0].type!=='Reading')throw Error('Испытательный элемент не является проверенной виртуальной кнопкой');
 validateTestScenario(model);
}
export function buttonValue(params){const v=params?.[TEST_BUTTON];return (typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&[0,1].includes(Number(v))?String(Number(v)):null}

// Accept only the exact topic of this physical device and a binary state.
export function buttonStatus(data,model){
 const prefix=model?.settings?.mqttPrefix;
 if(typeof prefix!=='string'||data?.topic!==prefix+'/'+TEST_DEVICE+'/'+TEST_BUTTON)return null;
 return buttonValue({[TEST_BUTTON]:data.status});
}
