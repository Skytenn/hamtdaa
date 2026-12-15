import type {NextConfig} from 'next'
const config:NextConfig={devIndicators:false,serverExternalPackages:['firebase-admin','sharp'],experimental:{cpus:2}}
export default config
