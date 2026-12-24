import { IJobSourceStrategy } from './strategy.interface.js';
import { RippleHireAdapter } from './adapters/ripplehire.adapter.js';
import { WorkdayAdapter } from './adapters/workday.adapter.js';
import { IcimsAdapter } from './adapters/icims.adapter.js';
import { GreenhouseAdapter } from './adapters/greenhouse.adapter.js';
import { LeverAdapter } from './adapters/lever.adapter.js';
import { AshbyAdapter } from './adapters/ashby.adapter.js';
import { SmartRecruitersAdapter } from './adapters/smartrecruiters.adapter.js';
import { PhenomAdapter } from './adapters/phenom.adapter.js';
import { OracleRecruitingAdapter } from './adapters/oracleRecruiting.adapter.js';
import { SuccessFactorsAdapter } from './adapters/successfactors.adapter.js';
import { InfosysAdapter } from './adapters/infosys.adapter.js';
import { ZohoRecruitAdapter } from './adapters/zohoRecruit.adapter.js';
import { KekaAdapter } from './adapters/keka.adapter.js';
import { CsodAdapter } from './adapters/csod.adapter.js';
import { AmazonJobsAdapter } from './adapters/amazonJobs.adapter.js';
import { TurbohireAdapter } from './adapters/turbohire.adapter.js';
import { DirectJsonStrategy } from './strategies/directJson.strategy.js';
import { JsonLdStrategy } from './strategies/jsonLd.strategy.js';
import { EmbeddedStateStrategy } from './strategies/embeddedState.strategy.js';
import { DiscoveredApiStrategy } from './strategies/discoveredApi.strategy.js';
import { CommonRestEndpointsStrategy } from './strategies/commonRestEndpoints.strategy.js';
import { XmlFeedStrategy } from './strategies/xmlFeed.strategy.js';
import { HtmlRepeatedStructureStrategy } from './strategies/htmlRepeatedStructure.strategy.js';
import { BrowserRenderedStrategy } from './strategies/browserRendered.strategy.js';

export class AdapterRegistry {
  private static strategies: IJobSourceStrategy[] = [
    // Specialized ATS Accelerators (priorities 10 - 19)
    new RippleHireAdapter(),
    new WorkdayAdapter(),
    new OracleRecruitingAdapter(),
    new SuccessFactorsAdapter(),
    new IcimsAdapter(),
    new GreenhouseAdapter(),
    new LeverAdapter(),
    new AshbyAdapter(),
    new SmartRecruitersAdapter(),
    new PhenomAdapter(),
    new InfosysAdapter(),
    new ZohoRecruitAdapter(),
    new KekaAdapter(),
    new CsodAdapter(),
    new AmazonJobsAdapter(),
    new TurbohireAdapter(),

    // Generic Structured Data Strategies (priorities 20 - 39)
    new DirectJsonStrategy(),
    new JsonLdStrategy(),
    new EmbeddedStateStrategy(),
    new DiscoveredApiStrategy(),
    new CommonRestEndpointsStrategy(),
    new XmlFeedStrategy(),

    // Generic HTML Strategies (priorities 40+)
    new HtmlRepeatedStructureStrategy(),

    // Generic Browser Rendered Fallback (priorities 45+)
    new BrowserRenderedStrategy()
  ];

  /**
   * Retrieves all registered strategies sorted by priority order.
   */
  public static getAllStrategies(): IJobSourceStrategy[] {
    return [...this.strategies].sort((a, b) => a.priority - b.priority);
  }

  /**
   * Allows registering future custom or vendor adapters dynamically.
   */
  public static registerStrategy(strategy: IJobSourceStrategy): void {
    this.strategies.push(strategy);
    this.strategies.sort((a, b) => a.priority - b.priority);
  }
}
