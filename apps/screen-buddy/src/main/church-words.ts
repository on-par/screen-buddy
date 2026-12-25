// Words the bundled dictionaries lack or would flag in church text (spec 12.2). Lower case; compared by `wordKey`.
const list = (words: string): string[] => words.trim().split(/\s+/)

/** Archaic hymn words. An apostrophe in front ('twas) is not part of the word that is checked. */
export const HYMN_WORDS = list(`
  thee thou thy thine thyself ye hath hast doth dost didst hadst wast wert art shalt wilt canst couldst wouldst shouldst
  mayst mayest mightst mightest knowest knoweth seest seeth cometh goeth giveth taketh maketh leadeth restoreth
  loveth liveth reigneth believeth saith sayeth sayest speaketh hearest heareth lovest
  o'er e'er ne'er howe'er whate'er whene'er where'er whoe'er whatsoe'er e'en heav'n heav'nly giv'n pow'r pow'rs
  pow'rful show'rs flow'rs tow'r vict'ry glor'ous ev'ry ev'rything ev'ning ransom'd redeem'd bless'd blest wand'ring
  twas tis twill twould twere twixt neath gainst midst amidst whence whither thither hither hence thence wherefore
  wretch hark lo behold yonder ere nigh henceforth evermore forevermore unto betwixt begotten vouchsafe quicken
  hallowed beseech ascribe diadem bulwark verdant fetters dross ebon meet
`)

/** Common biblical names and places. Book names come from scripture.ts. */
export const BIBLE_NAMES = list(`
  jesus christ god yahweh jehovah messiah immanuel emmanuel adonai elohim yeshua abba jah
  aaron abednego abel abigail abimelech abishai abner abraham abram absalom achan adam adonijah aeneas agabus agrippa
  ahab ahasuerus ahaz ahaziah ahimelech ananias andrew anna annas apollos aquila archippus aristarchus artaxerxes asa
  asaph asher athaliah augustus azariah baal babel balaam balak barabbas barak barnabas bartholomew bartimaeus baruch
  bathsheba beelzebub belial belshazzar belteshazzar benaiah benjamin berea bernice bethuel bezalel bildad bilhah boaz
  caesar caiaphas cain caleb canaan cephas chedorlaomer chloe cleopas clopas cornelius cush cyrus dagon damaris darius
  dathan david deborah delilah demas demetrius diana dinah dorcas eldad eleazar eli eliab eliakim eliezer elihu elijah
  eliphaz elisabeth elisha elizabeth elkanah enoch enos epaphras epaphroditus ephraim ephron erastus esau esther
  eunice euodia eutychus eve felix festus gabriel gad gaius gamaliel gehazi gershom gershon gideon goliath gomer hagar
  haman hananiah hannah haran herod herodias hezekiah hilkiah hiram hophni hur hushai ichabod isaac iscariot ishbosheth
  ishmael israel israelite israelites issachar jabez jacob jael jairus japheth jared jason jedidiah jehoahaz jehoash
  jehoiachin jehoiada jehoiakim jehoram jehoshaphat jehosheba jehu jemimah jephthah jeroboam jesse jethro jezebel joab
  joanna joash jochebed jonathan joram joseph josiah jotham jubal judah judas kedar keturah kezia kohath korah laban
  lazarus leah lemuel levi levite levites linus lois lot lucifer lydia maacah malchus mammon manasseh manoah martha mary
  matthias melchizedek melchisedec mephibosheth merab meshach methuselah michal midian midianite midianites miriam moab
  moabite moabites molech mordecai moses naaman nabal naboth nadab nahor naomi naphtali nathan nathanael nebuchadnezzar
  nehushtan nicodemus nimrod noah obed omri onan onesimus onesiphorus orpah othniel paul peninnah peter pharaoh pharaohs
  pharisee pharisees phebe philip phinehas phoebe phygelus pilate pontius potiphar priscilla quirinius rabshakeh rachel
  rahab rebekah rebecca rehoboam reuben rhoda rufus sadducee sadducees salome samson samuel sanballat sapphira sarah
  sarai satan saul sennacherib seraphim cherubim seth shadrach shamgar shaphan shem sheba shiloh shimei silas silvanus
  simeon simon sisera solomon sosthenes stephanas stephen susanna syntyche tabitha tamar terah tertius tertullus
  theophilus thaddaeus thomas tiberius titus tobiah trophimus tychicus uriah uzzah uzziah vashti zacchaeus zadok
  zebedee zebulun zechariah zedekiah zerubbabel zilpah zipporah zophar
  achaia antioch arabia aram ararat areopagus arimathea armageddon ashdod ashkelon assyria assyrian assyrians athens
  babylon babylonian babylonians bashan beersheba bethany bethel bethesda bethlehem bethphage bethsaida caesarea calvary
  cana canaanite canaanites capernaum carmel cenchreae chaldea chaldean chaldeans chorazin cilicia colossae corinth
  crete cyprus cyrene damascus decapolis derbe eden edom edomite edomites egypt ekron elim emmaus endor engedi ephesus
  ephratah ephrathah euphrates galatia galilee galilean gath gaza gennesaret gerasene gerasenes gerizim gethsemane
  gibeah gibeon gihon gilboa gilead gilgal golgotha gomorrah goshen hebron hermon hinnom horeb iconium idumea israel
  jabbok jebus jebusite jebusites jericho jerusalem jezreel joppa jordan judea judaea kadesh kidron laodicea laodiceans
  lebanon lydda lystra macedonia magdala magdalene malta mamre marah meribah massah megiddo mesopotamia miletus mizpah
  moriah myra nain nazarene nazareth nebo negev nephilim nineveh ninevite ninevites olivet ophir padan parthians patmos
  peniel penuel perga pergamum phenicia philadelphia philippi philistia philistine philistines pisgah pisidia pontus
  ptolemais raamses rephidim rome samaria samaritan samaritans sardis seir shechem shiloh shinar shittim sidon siloam
  sinai smyrna sodom succoth sychar syria tarshish tarsus tekoa thessalonica thyatira tigris troas tyre zarephath
  zion ziklag zoar
`)

/** Common church words, left out of the checks only when "Include church words" is on. */
export const CHURCH_WORDS = list(`
  hallelujah alleluia halleluiah hosanna hosannas emmanuel immanuel ebenezer selah maranatha amen agape koinonia kyrie
  eleison gloria excelsis deo doxology benediction invocation introit offertory eucharist eucharistic paraclete parousia
  shekinah shalom hineni chesed hesed ruach kadosh sabaoth tetragrammaton trinitarian triune christlike godhead
  christology soteriology ecclesiology pneumatology eschatology eschaton eschatological exegesis hermeneutic
  hermeneutics homiletics kerygma sanctification propitiation expiation justification glorification regeneration
  consubstantiation transubstantiation incarnate incarnational atonement intercessor intercessory lectionary liturgy
  liturgical catechism catechumen paschal maundy epiphany pentecost pentecostal ascensiontide eastertide christmastide
  advent lenten tenebrae sanctus benedictus magnificat nunc dimittis vesper vespers compline matins narthex chancel nave
  sacristy vestry baptistry baptistery credobaptism paedobaptism presbyter presbyterian presbytery episcopal lutheran
  wesleyan methodist anabaptist nazarene septuagint vulgate apocrypha apocryphal pseudepigrapha masoretic
  discipleship disciple disciples discipling discipled churchwide multisite livestream livestreamed prechorus
  chorus refrain outro vamp vbs awana worshipers worshippers worshiping worshipping worshiped worshipped
  coram dei soli sola fide gratia scriptura solus christus deus imago
`)

/** Everyday lyric words, offered before rarer words the dictionary finds just as near ("grase" is "grace", not "grade"). */
export const LYRIC_WORDS = list(`
  the and with that this should heaven heavens grace praise praises mercy mercies glory wretch lord lamb blood spirit soul
  savior saviour faith holy hope love heart worship cross grave light peace power throne king kingdom sing song name
`)
