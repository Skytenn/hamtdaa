import next from "eslint-config-next/core-web-vitals"
export default [...next,{ignores:[".next/**","public/**","next-env.d.ts"]},{rules:{"react-hooks/set-state-in-effect":"off","react-hooks/immutability":"off"}}]
