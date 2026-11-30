// Readable presentation for historical model explanations. Original evidence stays intact.
export function relationExplanation(relation){const raw=String(relation?.reason||'');const rules=[
 [/量测是工艺闭环的一半[\s\S]*验收[\s\S]*反馈/,'量测通过验收、反馈和诊断，帮助工艺判断是否达标、是否需要调整。'],
 [/产线步骤名[\s\S]*AA ADI CD Measure/,'AA 层的步骤名把层、检查时机和量测对象组合在一起，是命名规则的具体例子。'],
 [/ADI[\s\S]*可返工[\s\S]*最后一道关口/,'ADI 位于刻蚀前，仍可去胶重做，所以产线会格外重视这一检查关口。'],
 [/ADI CD读数[\s\S]*ADI检查时机/,'ADI 是显影后的量测时机；此时的 CD 读数反映光刻胶图形的尺寸。'],
 [/AEI CD读数[\s\S]*AEI检查时机/,'AEI 的 CD 读数反映刻蚀后膜图形的尺寸与形貌，用于检查刻蚀结果。'],
 [/CD管单层内尺寸[\s\S]*OVL管层间位置/,'CD 检查图形有多宽，OVL 检查层与层是否对齐，两者共同影响图形精度。'],
 [/电子束使胶收缩[\s\S]*ADI/,'ADI 量的是光刻胶图形；用 CD-SEM 量测时，电子束可能使胶收缩，读数因此偏小。'],
 [/OCD模型依赖导致系统性偏移[\s\S]*TEM/,'OCD 的反演结果受模型影响，可用 TEM 的剖面结果定期校准并交叉核对。'],
 [/量测系统能力占用CD预算/,'量测本身也有误差，这部分误差会占用 CD 的精度预算。'],
 [/三维结构[\s\S]*OCD多角度反演/,'顶视看不到埋层和侧壁时，可结合 OCD 多角度反演与 TEM 抽检获取信息。'],
 [/高深宽比孔底部[\s\S]*OCD反演/,'深孔底部难以直接从顶面量到，可用 OCD 反演并配合剖面 TEM 核对。'],
 [/剖面TEM被列为高深宽比孔/,'剖面 TEM 可帮助查看深孔内部和底部的信息。'],
 [/顶视CD不等于有效CD/,'顶视宽度未必代表电学有效宽度，需要把剖面结果与电学量测结合核对。'],
 [/三维结构[\s\S]*CD-SAXS[\s\S]*探索/,'CD-SAXS 可探索三维或埋层结构的量测，原文将其标为仍在探索中的方法。']
 ];const known=rules.find(([pattern])=>pattern.test(raw));return known?known[1]:raw.replace(/\bcard[-_]\d+(?:的|指出|说明|给出|将)?/g,'').replace(/[（(]\s*e\d+(?:\s*[、,，]\s*e?\d+)*\s*[）)]/g,'').trim()||'点击查看这两个知识点的原文关系依据。';}
