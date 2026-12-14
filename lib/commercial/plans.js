import {commercialError} from './errors.js';

export const PLAN_IDS=Object.freeze(['free','developer','team','enterprise']);

const freezeEntitlements=value=>Object.freeze({...value});
const REGISTRY=Object.freeze({
  free:freezeEntitlements({
    maxProjects:2,monthlyEvaluations:30,historyDays:7,privateProjects:false,
    apiKeys:false,ciTokens:false,ciEnforcement:false,regressionHistory:false,
    jsonExport:false,organizationMembers:1,policyManagement:false,
    auditExport:false,enterpriseSelfHosting:false
  }),
  developer:freezeEntitlements({
    maxProjects:10,monthlyEvaluations:500,historyDays:30,privateProjects:true,
    apiKeys:true,ciTokens:false,ciEnforcement:false,regressionHistory:true,
    jsonExport:true,organizationMembers:1,policyManagement:false,
    auditExport:false,enterpriseSelfHosting:false
  }),
  team:freezeEntitlements({
    maxProjects:100,monthlyEvaluations:5000,historyDays:365,privateProjects:true,
    apiKeys:true,ciTokens:true,ciEnforcement:true,regressionHistory:true,
    jsonExport:true,organizationMembers:10,policyManagement:true,
    auditExport:true,enterpriseSelfHosting:false
  }),
  enterprise:freezeEntitlements({
    maxProjects:10000,monthlyEvaluations:100000,historyDays:3650,privateProjects:true,
    apiKeys:true,ciTokens:true,ciEnforcement:true,regressionHistory:true,
    jsonExport:true,organizationMembers:1000,policyManagement:true,
    auditExport:true,enterpriseSelfHosting:true
  })
});

export function getPlanEntitlements(planId){
  const value=REGISTRY[String(planId||'').toLowerCase()];
  if(!value)throw commercialError('UNKNOWN_PLAN',400);
  return value;
}

export {getPublicPlans} from '../shared/public-plans.js';
