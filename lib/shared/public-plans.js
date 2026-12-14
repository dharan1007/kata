const PUBLIC_PLANS=Object.freeze([
  Object.freeze({id:'free',name:'Free and open source',priceInrMonthly:0,description:'Use the KATA core without a subscription. Run it locally or self-host it; shared managed hosting is bounded by operator capacity and upstream service limits.',features:Object.freeze(['MIT-licensed source','No KATA account or subscription required','Local and self-hosted use','Bounded shared-hosted capacity'])})
]);

export function getPublicPlans(){
  return PUBLIC_PLANS.map(plan=>Object.freeze({...plan,features:Object.freeze([...plan.features])}));
}
