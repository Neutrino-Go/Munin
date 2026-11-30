// Display only: billing snapshots and the ledger retain their original precision.
const decimals=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false});
export const formatCny=value=>Number.isFinite(value)?'¥'+decimals.format(Math.abs(value)<.005?0:value):'待核对';
