'use strict';

// Palette text and error text for the Functions extension.
//
// Self-contained (no other extension's modules). The locale rule is inlined; Chinese is one
// language, 简体 and 繁體 are two written forms of it, and a 'zh*' tag is never served
// English text -- tags without a word list of their own borrow one of the two Chinese lists.
//
// Block text carries the parameter types ON the block (每个参数和返回值都有类型菜单), which is
// what makes a function's signature readable in the workspace.
//
// Only wording is localised: the stored values ('int', '+', the user's names) never change,
// so a project saved in one language runs unchanged in another. Function bodies are real
// Scratch blocks, so their text is Scratch's own -- nothing here translates them.

const STRINGS = {
    en: {
        name: 'Functions',
        names: {functions: 'Functions', objects: 'Classes', modules: 'Modules'},
        lists: {registry: 'object registry', classTable: '$fields'},
        blocks: {
            define1: 'define [SCOPE] function [NAME] with [A1] : [TA1] returns [RT]',
            define2: 'define [SCOPE] function [NAME] with [A1] : [TA1] , [A2] : [TA2] returns [RT]',
            define3: 'define [SCOPE] function [NAME] with [A1] : [TA1] , [A2] : [TA2] , [A3] : [TA3] returns [RT]',
            define4: 'define [SCOPE] function [NAME] with [A1] : [TA1] , [A2] : [TA2] , [A3] : [TA3] , [A4] : [TA4] returns [RT]',
            define5: 'define [SCOPE] function [NAME] with [A1] : [TA1] , [A2] : [TA2] , [A3] : [TA3] , [A4] : [TA4] , [A5] : [TA5] returns [RT]',
            define6: 'define [SCOPE] function [NAME] with [A1] : [TA1] , [A2] : [TA2] , [A3] : [TA3] , [A4] : [TA4] , [A5] : [TA5] , [A6] : [TA6] returns [RT]',
            call1: 'call function [NAME] with [A1]',
            call2: 'call function [NAME] with [A1] [A2]',
            call3: 'call function [NAME] with [A1] [A2] [A3]',
            call4: 'call function [NAME] with [A1] [A2] [A3] [A4]',
            call5: 'call function [NAME] with [A1] [A2] [A3] [A4] [A5]',
            call6: 'call function [NAME] with [A1] [A2] [A3] [A4] [A5] [A6]',
            returnValue: 'return [VALUE]',
            param: 'parameter [NAME]',
            setLocal: 'set local [NAME] to [VALUE]',
            local: 'local [NAME]',
            breakLoop: 'break out of the loop',
            continueLoop: 'skip this round',
            listItem: 'item [INDEX] of list [LIST]',
            listLength: 'length of list [LIST]',
            deleteFunction: 'delete function [NAME]',
            callNamed: 'call {name} ({scope}) {slots}',
            expandArity: 'show every parameter count (1-6)',
            collapseArity: 'only the parameter counts in use',
            defineClass: 'define [SCOPE] class [CLASS] extends [PARENT] with fields [F1] [F2] [F3]',
            addField: 'give class [CLASS] field [FIELD]',
            addExtend: 'make class [CLASS] extend [PARENT]',
            defineClassBare: 'define class [CLASS]',
            newObject: 'new [CLASS]',
            objectField: '[OBJECT] field [FIELD]',
            objectSet: 'set [OBJECT] field [FIELD] to [VALUE]',
            thisField: 'my field [FIELD]',
            setThisField: 'set my field [FIELD] to [VALUE]',
            objectClass: 'class of [OBJECT]',
            methodDefine1: 'define [SCOPE] method [NAME] of [CLASS] with [A1] : [TA1] returns [RT]',
            methodDefine2: 'define [SCOPE] method [NAME] of [CLASS] with [A1] : [TA1] , [A2] : [TA2] returns [RT]',
            methodDefine3: 'define [SCOPE] method [NAME] of [CLASS] with [A1] : [TA1] , [A2] : [TA2] , [A3] : [TA3] returns [RT]',
            methodDefine4: 'define [SCOPE] method [NAME] of [CLASS] with [A1] : [TA1] , [A2] : [TA2] , [A3] : [TA3] , [A4] : [TA4] returns [RT]',
            methodDefine5: 'define [SCOPE] method [NAME] of [CLASS] with [A1] : [TA1] , [A2] : [TA2] , [A3] : [TA3] , [A4] : [TA4] , [A5] : [TA5] returns [RT]',
            methodDefine6: 'define [SCOPE] method [NAME] of [CLASS] with [A1] : [TA1] , [A2] : [TA2] , [A3] : [TA3] , [A4] : [TA4] , [A5] : [TA5] , [A6] : [TA6] returns [RT]',
            objectCall1: 'call method [NAME] of [OBJECT] with [A1]',
            objectCall2: 'call method [NAME] of [OBJECT] with [A1] [A2]',
            objectCall3: 'call method [NAME] of [OBJECT] with [A1] [A2] [A3]',
            objectCall4: 'call method [NAME] of [OBJECT] with [A1] [A2] [A3] [A4]',
            objectCall5: 'call method [NAME] of [OBJECT] with [A1] [A2] [A3] [A4] [A5]',
            objectCall6: 'call method [NAME] of [OBJECT] with [A1] [A2] [A3] [A4] [A5] [A6]',
            saveModule: 'save module [MODULE] with [NAMES]',
            loadModule: 'load module [MODULE]',
            deleteModule: 'delete module [MODULE]',
            moduleList: 'modules',
            moduleHome: 'where modules live',
            moduleMemory: '(memory only, lost on restart)'
        },
        scopes: {local: 'local', global: 'global'},
        types: {
            int: 'integer',
            float: 'float',
            text: 'text',
            bool: 'boolean',
            list: 'list',
            any: 'any'
        }
    },
    // Wording follows Scratch's own Simplified Chinese blocks: half-width "?" for questions,
    // "，" inside a block, and 参数/列表/返回/删除 as Scratch names them.
    'zh-cn': {
        name: '函数',
        names: {functions: '函数', objects: '类与对象', modules: '模块'},
        lists: {registry: '对象类表', classTable: '$对象表'},
        blocks: {
            define1: '定义[SCOPE]函数 [NAME]，参数 [A1]：[TA1]，返回 [RT]',
            define2: '定义[SCOPE]函数 [NAME]，参数 [A1]：[TA1]，[A2]：[TA2]，返回 [RT]',
            define3: '定义[SCOPE]函数 [NAME]，参数 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，返回 [RT]',
            define4: '定义[SCOPE]函数 [NAME]，参数 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，返回 [RT]',
            define5: '定义[SCOPE]函数 [NAME]，参数 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，[A5]：[TA5]，返回 [RT]',
            define6: '定义[SCOPE]函数 [NAME]，参数 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，[A5]：[TA5]，[A6]：[TA6]，返回 [RT]',
            call1: '调用函数 [NAME]，参数 [A1]',
            call2: '调用函数 [NAME]，参数 [A1] [A2]',
            call3: '调用函数 [NAME]，参数 [A1] [A2] [A3]',
            call4: '调用函数 [NAME]，参数 [A1] [A2] [A3] [A4]',
            call5: '调用函数 [NAME]，参数 [A1] [A2] [A3] [A4] [A5]',
            call6: '调用函数 [NAME]，参数 [A1] [A2] [A3] [A4] [A5] [A6]',
            returnValue: '返回 [VALUE]',
            param: '参数 [NAME]',
            setLocal: '把局部 [NAME] 设为 [VALUE]',
            local: '局部 [NAME]',
            breakLoop: '跳出循环',
            continueLoop: '跳过本轮',
            listItem: '列表 [LIST] 的第 [INDEX] 项',
            listLength: '列表 [LIST] 的长度',
            deleteFunction: '删除函数 [NAME]',
            callNamed: '调用 {name}（{scope}）{slots}',
            expandArity: '展开全部参数个数（1–6）',
            collapseArity: '只显示在用的参数个数',
            defineClass: '定义[SCOPE]类 [CLASS] 继承 [PARENT]，字段 [F1] [F2] [F3]',
            addField: '给类 [CLASS] 加字段 [FIELD]',
            addExtend: '让类 [CLASS] 继承 [PARENT]',
            defineClassBare: '定义类 [CLASS]',
            newObject: '新建 [CLASS]',
            objectField: '对象 [OBJECT] 的 [FIELD]',
            objectSet: '把对象 [OBJECT] 的 [FIELD] 设为 [VALUE]',
            thisField: '本对象 [FIELD]',
            setThisField: '把本对象 [FIELD] 设为 [VALUE]',
            objectClass: '对象 [OBJECT] 的类',
            methodDefine1: '定义[SCOPE] [CLASS] 的方法 [NAME]，参数 [A1]：[TA1]，返回 [RT]',
            methodDefine2: '定义[SCOPE] [CLASS] 的方法 [NAME]，参数 [A1]：[TA1]，[A2]：[TA2]，返回 [RT]',
            methodDefine3: '定义[SCOPE] [CLASS] 的方法 [NAME]，参数 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，返回 [RT]',
            methodDefine4: '定义[SCOPE] [CLASS] 的方法 [NAME]，参数 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，返回 [RT]',
            methodDefine5: '定义[SCOPE] [CLASS] 的方法 [NAME]，参数 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，[A5]：[TA5]，返回 [RT]',
            methodDefine6: '定义[SCOPE] [CLASS] 的方法 [NAME]，参数 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，[A5]：[TA5]，[A6]：[TA6]，返回 [RT]',
            objectCall1: '调用 [OBJECT] 的方法 [NAME]，参数 [A1]',
            objectCall2: '调用 [OBJECT] 的方法 [NAME]，参数 [A1] [A2]',
            objectCall3: '调用 [OBJECT] 的方法 [NAME]，参数 [A1] [A2] [A3]',
            objectCall4: '调用 [OBJECT] 的方法 [NAME]，参数 [A1] [A2] [A3] [A4]',
            objectCall5: '调用 [OBJECT] 的方法 [NAME]，参数 [A1] [A2] [A3] [A4] [A5]',
            objectCall6: '调用 [OBJECT] 的方法 [NAME]，参数 [A1] [A2] [A3] [A4] [A5] [A6]',
            saveModule: '保存模块 [MODULE]，包含 [NAMES]',
            loadModule: '载入模块 [MODULE]',
            deleteModule: '删除模块 [MODULE]',
            moduleList: '模块列表',
            moduleHome: '模块存放位置',
            moduleMemory: '（内存，重启即丢）'
        },
        scopes: {local: '局部', global: '全局'},
        types: {
            int: '整数',
            float: '浮点',
            text: '文本',
            bool: '布尔',
            list: '列表',
            any: '任意'
        }
    },
    // 繁體中文. 函式 (not 函數), 清單 for Scratch's list, 回傳 for "return", 參數/型別 wording
    // follows Scratch's zh-tw blocks.
    'zh-tw': {
        name: '函式',
        names: {functions: '函式', objects: '類別與物件', modules: '模組'},
        lists: {registry: '物件類別表', classTable: '$欄位'},
        blocks: {
            define1: '定義[SCOPE]函式 [NAME]，參數 [A1]：[TA1]，回傳 [RT]',
            define2: '定義[SCOPE]函式 [NAME]，參數 [A1]：[TA1]，[A2]：[TA2]，回傳 [RT]',
            define3: '定義[SCOPE]函式 [NAME]，參數 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，回傳 [RT]',
            define4: '定義[SCOPE]函式 [NAME]，參數 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，回傳 [RT]',
            define5: '定義[SCOPE]函式 [NAME]，參數 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，[A5]：[TA5]，回傳 [RT]',
            define6: '定義[SCOPE]函式 [NAME]，參數 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，[A5]：[TA5]，[A6]：[TA6]，回傳 [RT]',
            call1: '呼叫函式 [NAME]，參數 [A1]',
            call2: '呼叫函式 [NAME]，參數 [A1] [A2]',
            call3: '呼叫函式 [NAME]，參數 [A1] [A2] [A3]',
            call4: '呼叫函式 [NAME]，參數 [A1] [A2] [A3] [A4]',
            call5: '呼叫函式 [NAME]，參數 [A1] [A2] [A3] [A4] [A5]',
            call6: '呼叫函式 [NAME]，參數 [A1] [A2] [A3] [A4] [A5] [A6]',
            returnValue: '回傳 [VALUE]',
            param: '參數 [NAME]',
            setLocal: '把局部 [NAME] 設為 [VALUE]',
            local: '局部 [NAME]',
            breakLoop: '跳出迴圈',
            continueLoop: '跳過這一輪',
            listItem: '清單 [LIST] 的第 [INDEX] 項',
            listLength: '清單 [LIST] 的長度',
            deleteFunction: '刪除函式 [NAME]',
            callNamed: '呼叫 {name}（{scope}）{slots}',
            expandArity: '展開全部參數個數（1–6）',
            collapseArity: '只顯示在用的參數個數',
            defineClass: '定義[SCOPE]類別 [CLASS] 繼承 [PARENT]，欄位 [F1] [F2] [F3]',
            addField: '給類別 [CLASS] 加欄位 [FIELD]',
            addExtend: '讓類別 [CLASS] 繼承 [PARENT]',
            defineClassBare: '定義類別 [CLASS]',
            newObject: '新建 [CLASS]',
            objectField: '物件 [OBJECT] 的 [FIELD]',
            objectSet: '把物件 [OBJECT] 的 [FIELD] 設為 [VALUE]',
            thisField: '本物件 [FIELD]',
            setThisField: '把本物件 [FIELD] 設為 [VALUE]',
            objectClass: '物件 [OBJECT] 的類別',
            methodDefine1: '定義[SCOPE] [CLASS] 的方法 [NAME]，參數 [A1]：[TA1]，回傳 [RT]',
            methodDefine2: '定義[SCOPE] [CLASS] 的方法 [NAME]，參數 [A1]：[TA1]，[A2]：[TA2]，回傳 [RT]',
            methodDefine3: '定義[SCOPE] [CLASS] 的方法 [NAME]，參數 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，回傳 [RT]',
            methodDefine4: '定義[SCOPE] [CLASS] 的方法 [NAME]，參數 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，回傳 [RT]',
            methodDefine5: '定義[SCOPE] [CLASS] 的方法 [NAME]，參數 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，[A5]：[TA5]，回傳 [RT]',
            methodDefine6: '定義[SCOPE] [CLASS] 的方法 [NAME]，參數 [A1]：[TA1]，[A2]：[TA2]，[A3]：[TA3]，[A4]：[TA4]，[A5]：[TA5]，[A6]：[TA6]，回傳 [RT]',
            objectCall1: '呼叫 [OBJECT] 的方法 [NAME]，參數 [A1]',
            objectCall2: '呼叫 [OBJECT] 的方法 [NAME]，參數 [A1] [A2]',
            objectCall3: '呼叫 [OBJECT] 的方法 [NAME]，參數 [A1] [A2] [A3]',
            objectCall4: '呼叫 [OBJECT] 的方法 [NAME]，參數 [A1] [A2] [A3] [A4]',
            objectCall5: '呼叫 [OBJECT] 的方法 [NAME]，參數 [A1] [A2] [A3] [A4] [A5]',
            objectCall6: '呼叫 [OBJECT] 的方法 [NAME]，參數 [A1] [A2] [A3] [A4] [A5] [A6]',
            saveModule: '儲存模組 [MODULE]，包含 [NAMES]',
            loadModule: '載入模組 [MODULE]',
            deleteModule: '刪除模組 [MODULE]',
            moduleList: '模組清單',
            moduleHome: '模組存放位置',
            moduleMemory: '（記憶體，重啟即遺失）'
        },
        scopes: {local: '局部', global: '全域'},
        types: {
            int: '整數',
            float: '浮點',
            text: '文字',
            bool: '布林',
            list: '清單',
            any: '任意'
        }
    }
};

// Error text. Placeholders use plain braces ({NAME}) because these strings are answers, not
// blocks; the leading ✗ is the convention the Dictionary extension uses too.
const ERRORS = {
    en: {
        unknownFunction: '✗ function {NAME} is not defined on this sprite',
        noClass: '✗ class {NAME} is not defined on this sprite',
        fieldsChanged: '✗ the fields of class {CLASS} changed after its objects were created; add fields before 新建',
        multiParent: '✗ class {CLASS} has more than one parent; multiple inheritance is not allowed',
        noMethod: '✗ class {CLASS} has no method {NAME}',
        noField: '✗ class {CLASS} has no field {FIELD}',
        badObject: '✗ {OBJECT} is not an object of this project',
        thisOutsideMethod: '✗ 本对象 / 设本对象 can only be used inside a method',
        objectWriteInFunction: '✗ a plain function may only read objects; 新建 / 设对象 / 调用方法 belong in a method or a script',
        emptyModule: '✗ the module name cannot be empty',
        emptyModuleNames: '✗ name what to save (separate names with commas or spaces)',
        noDefinitions: '✗ none of these definitions were found: {NAMES}',
        badModule: '✗ this module file cannot be read (bad format or version)',
        noModule: '✗ there is no module {NAME}',
        moduleWriteFailed: '✗ could not write the module: {DETAIL}',
        moduleDeleteFailed: '✗ could not delete the module: {DETAIL}',
        badParam: '✗ function {NAME} expected parameter {POS} to be {EXPECTED}, got {GOT}',
        badReturn: '✗ function {NAME} declares {EXPECTED} but returned {GOT}',
        noReturn: '✗ function {NAME} finished without reaching return',
        unknownParam: '✗ {NAME} is not a parameter of this function',
        notAllowed: '✗ this block is not allowed inside a function: {OPCODE}',
        notInLoop: '✗ break and skip only work inside a loop',
        tooDeep: '✗ the function calls itself too many times (depth limit)',
        primitiveMissing: '✗ Scratch has no such block in this version: {OPCODE}',
        tooComplex: '✗ the function body is too large to run',
        loopTooLong: '✗ a loop in the function ran too many times',
        emptyName: '✗ a function needs a name',
        deletedFunction: '✗ function {NAME} was removed by 删除函数; run 定义函数 again to restore it',
        dupParam: '✗ two parameters are both called {NAME}',
        bodyMissing: '✗ the definition block of {NAME} is gone; run define function again',
        listMissing: '✗ there is no list named {NAME} on this sprite',
        badIndex: '✗ {INDEX} is not a position (counting starts at 1)',
        indexOutOfRange: '✗ list {NAME} has {COUNT} items, so there is no item {INDEX}'
    },
    'zh-cn': {
        unknownFunction: '✗ 这个角色里没有函数 {NAME}',
        noClass: '✗ 这个角色里没有类 {NAME}',
        fieldsChanged: '✗ 类 {CLASS} 的字段在新建对象之后被改过；请先定义好字段，再新建对象',
        multiParent: '✗ 类 {CLASS} 指定了不止一个父类；不允许继承多个父类',
        noMethod: '✗ 类 {CLASS} 没有方法 {NAME}',
        noField: '✗ 类 {CLASS} 没有字段 {FIELD}',
        badObject: '✗ {OBJECT} 不是这个工程里的对象',
        thisOutsideMethod: '✗ 「本对象 / 设本对象」只能用在方法里',
        objectWriteInFunction: '✗ 普通函数只能读对象；新建 / 设对象 / 调用方法请写在方法或脚本里',
        emptyModule: '✗ 模块名不能为空',
        emptyModuleNames: '✗ 保存模块要写明包含哪些名字（用逗号或空格分隔）',
        noDefinitions: '✗ 这些定义一个都没找到：{NAMES}',
        badModule: '✗ 这个模块文件读不懂（格式或版本不对）',
        noModule: '✗ 没有模块 {NAME}',
        moduleWriteFailed: '✗ 写模块失败：{DETAIL}',
        moduleDeleteFailed: '✗ 删模块失败：{DETAIL}',
        badParam: '✗ 函数 {NAME} 的第 {POS} 个参数应该是 {EXPECTED}，实际是 {GOT}',
        badReturn: '✗ 函数 {NAME} 声明返回 {EXPECTED}，实际返回 {GOT}',
        noReturn: '✗ 函数 {NAME} 跑完了，但没有走到「返回」',
        unknownParam: '✗ {NAME} 不是这个函数的参数',
        notAllowed: '✗ 函数体里不允许这个积木：{OPCODE}',
        notInLoop: '✗ 跳出循环 / 跳过本轮 只能用在循环里',
        tooDeep: '✗ 函数递归太深了',
        primitiveMissing: '✗ 当前 Scratch 版本里没有这个积木：{OPCODE}',
        tooComplex: '✗ 函数体太大，跑不完',
        loopTooLong: '✗ 函数里的循环次数太多',
        emptyName: '✗ 函数要有名字',
        deletedFunction: '✗ 函数 {NAME} 已被「删除函数」移除，重新运行一次「定义函数」即可恢复',
        dupParam: '✗ 有两个参数都叫 {NAME}',
        bodyMissing: '✗ 找不到 {NAME} 的定义积木，请重新运行「定义函数」',
        listMissing: '✗ 这个角色里没有名为 {NAME} 的列表',
        badIndex: '✗ {INDEX} 不是序号（从 1 开始数）',
        indexOutOfRange: '✗ 列表 {NAME} 只有 {COUNT} 项，没有第 {INDEX} 项'
    },
    'zh-tw': {
        unknownFunction: '✗ 這個角色裡沒有函式 {NAME}',
        noClass: '✗ 這個角色裡沒有類別 {NAME}',
        fieldsChanged: '✗ 類別 {CLASS} 的欄位在新建物件之後被改過；請先定義好欄位，再新建物件',
        multiParent: '✗ 類別 {CLASS} 指定了不只一個父類別；不允許繼承多個父類別',
        noMethod: '✗ 類別 {CLASS} 沒有方法 {NAME}',
        noField: '✗ 類別 {CLASS} 沒有欄位 {FIELD}',
        badObject: '✗ {OBJECT} 不是這個專案裡的物件',
        thisOutsideMethod: '✗ 「本物件 / 設本物件」只能用在方法裡',
        objectWriteInFunction: '✗ 一般函式只能讀物件；新建 / 設物件 / 呼叫方法請寫在方法或腳本裡',
        emptyModule: '✗ 模組名稱不能為空',
        emptyModuleNames: '✗ 儲存模組要寫明包含哪些名稱（用逗號或空格分隔）',
        noDefinitions: '✗ 這些定義一個都沒找到：{NAMES}',
        badModule: '✗ 這個模組檔案讀不懂（格式或版本不對）',
        noModule: '✗ 沒有模組 {NAME}',
        moduleWriteFailed: '✗ 寫入模組失敗：{DETAIL}',
        moduleDeleteFailed: '✗ 刪除模組失敗：{DETAIL}',
        badParam: '✗ 函式 {NAME} 的第 {POS} 個參數應該是 {EXPECTED}，實際是 {GOT}',
        badReturn: '✗ 函式 {NAME} 宣告回傳 {EXPECTED}，實際回傳 {GOT}',
        noReturn: '✗ 函式 {NAME} 跑完了，但沒有走到「回傳」',
        unknownParam: '✗ {NAME} 不是這個函式的參數',
        notAllowed: '✗ 函式裡不允許這個積木：{OPCODE}',
        notInLoop: '✗ 跳出迴圈 / 跳過這一輪 只能用在迴圈裡',
        tooDeep: '✗ 函式遞迴太深了',
        primitiveMissing: '✗ 目前 Scratch 版本裡沒有這個積木：{OPCODE}',
        tooComplex: '✗ 函式太大，跑不完',
        loopTooLong: '✗ 函式裡的迴圈次數太多',
        emptyName: '✗ 函式要有名字',
        deletedFunction: '✗ 函式 {NAME} 已被「刪除函式」移除，重新執行一次「定義函式」即可恢復',
        dupParam: '✗ 有兩個參數都叫 {NAME}',
        bodyMissing: '✗ 找不到 {NAME} 的定義積木，請重新執行「定義函式」',
        listMissing: '✗ 這個角色裡沒有名為 {NAME} 的清單',
        badIndex: '✗ {INDEX} 不是序號（從 1 開始數）',
        indexOutOfRange: '✗ 清單 {NAME} 只有 {COUNT} 項，沒有第 {INDEX} 項'
    }
};

// The locale rule lives in i18n-core.js (shared by every pack): a zh* locale always
// resolves to Chinese text, traditional written forms to zh-tw, everything else to en.
const {DEFAULT_LOCALE, selectLocale, pickLocale: corePickLocale} = require('./i18n-core');

const pickLocale = (hints) => corePickLocale(hints);

const strings = (locale) => STRINGS[selectLocale(locale)];
const errors = (locale) => ERRORS[selectLocale(locale)];

// Fill {NAME}/{EXPECTED}/... in an error template. Unknown placeholders stay as they are, so
// a missing value shows up in the text instead of turning into "undefined".
const fill = (template, params) => {
    let text = template;
    for (const [name, value] of Object.entries(params || {})) {
        text = text.split('{' + name + '}').join(String(value));
    }
    return text;
};

module.exports = {STRINGS, ERRORS, DEFAULT_LOCALE, selectLocale, pickLocale, strings, errors, fill};
