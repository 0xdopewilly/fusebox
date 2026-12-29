/** Read before the first paint (from the root layout's head script), so a folded app sidebar never jumps open and shut. */
export const RAIL_SCRIPT = `try{var r=localStorage.getItem("fb-rail");if(r==="1"||(r===null&&innerWidth<1180))document.documentElement.classList.add("rail")}catch(e){}`;
