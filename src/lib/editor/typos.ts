/**
 * English typos that auto-correct may fix by itself.
 *
 * Windows flags these words but rarely offers an automatic correction, and its first
 * suggestion can be the wrong word. So this list is deliberately short: every entry
 * isn't a word, name or common abbreviation, and has one sensible correction.
 * Auto-correct also needs Windows to agree that the word is misspelled.
 */
const LIST = [
  // Swapped letters
  "adn=and ahve=have alwasy=always alwyas=always aroudn=around coudl=could foudn=found freind=friend frmo=from",
  "gaurd=guard goign=going hte=the knwo=know liek=like mkae=make mroe=more peopel=people shoudl=should sitll=still",
  "somethign=something taht=that teh=the tehy=they theri=their thier=their thign=thing thnak=thank thnaks=thanks",
  "thsi=this tihs=this waht=what wehn=when whcih=which wiht=with wierd=weird wnat=want woudl=would wroking=working",
  "yuo=you yuor=your",
  // Missing apostrophes (not its, were, well, wont, cant or ill, which are words)
  "arent=aren't couldnt=couldn't didnt=didn't doesnt=doesn't dont=don't hadnt=hadn't hasnt=hasn't havent=haven't",
  "isnt=isn't shouldnt=shouldn't thats=that's wasnt=wasn't werent=weren't wouldnt=wouldn't youre=you're",
  // Common misspellings
  "becasue=because beacuse=because becuase=because befoer=before begining=beginning beleive=believe bewteen=between",
  "collegue=colleague commited=committed completly=completely concensus=consensus definately=definitely",
  "definatly=definitely definitly=definitely diffrent=different embarass=embarrass enviroment=environment",
  "existance=existence experiance=experience familar=familiar foward=forward goverment=government",
  "immediatly=immediately independant=independent intresting=interesting knowlege=knowledge libary=library",
  "maintainance=maintenance mispell=misspell neccessary=necessary necesary=necessary noticable=noticeable",
  "occassion=occasion occured=occurred occurence=occurrence occuring=occurring posession=possession",
  "prefered=preferred probaly=probably recieve=receive recieved=received recomend=recommend relevent=relevant",
  "remeber=remember responsability=responsibility seperate=separate seperately=separately similiar=similar",
  "somthing=something succesful=successful successfull=successful suprise=surprise tommorow=tomorrow",
  "tommorrow=tomorrow tomorow=tomorrow truely=truly unfortunatly=unfortunately untill=until usefull=useful",
  "writting=writing",
];

export const TYPOS: ReadonlyMap<string, string> = new Map(
  LIST.flatMap((line) => line.split(" ")).map((entry) => entry.split("=") as [string, string]),
);
