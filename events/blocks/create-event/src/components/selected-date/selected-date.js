import './selected-date.scss';
import { __ } from '@wordpress/i18n';
import calendarIcon from "../../../../../../inc/assets/img/icons/calendar.svg";
import locationIcon from "../../../../../../inc/assets/img/icons/pin-1.svg";
import dayjs from "dayjs";
import {useState, useEffect} from '@wordpress/element';
import {LocalizationProvider} from "@mui/x-date-pickers/LocalizationProvider";
import {AdapterDayjs} from "@mui/x-date-pickers/AdapterDayjs";
import {displayRooms, showVenue} from "../../../../../inc/values";


function SelectedDate(props) {
    dayjs.locale("nl");
    const [startDate, setStartDate] = useState(dayjs(props.date?.startDate));
    const [endDate, setEndDate] = useState(dayjs(props.date?.endDate));
    const [location, setLocation] = useState(props.date?.location);
    const [rooms, setRooms] = useState(props.date?.rooms);


    const isSameDay = (d1, d2) => {
        return d1.date() === d2.date() &&
            d1.month() === d2.month() &&
            d1.year() === d2.year();
    }

    let today = dayjs();

    useEffect(() => {
        setStartDate(dayjs(props.date.startDate));
        setEndDate(dayjs(props.date.endDate));
        setLocation(props.date.location);
        setRooms(props.date.rooms);
        today = dayjs();
    }, [props]);

    return (
        <div className="selected-date">
            <LocalizationProvider
                dateAdapter={AdapterDayjs}
                adapterLocale={'nl'}
            >
                {endDate.isBefore(today) && <p className="warning">{__('( ! ) This event has already taken place', 'soli-event')}</p>}
                <div className="date">
                    <img src={calendarIcon} alt=""/>
                    <span id="start-date">{startDate.format("DD MMMM YYYY (dddd)")}</span>
                    <span id="start-time">{startDate.format("HH:mm")}</span>
                    <span> - </span>
                    <span id="end-time">{endDate.format("HH:mm")}</span>
                    <span id="end-date">{!isSameDay(startDate, endDate) ? endDate.format("DD MMMM YYYY (dddd)") : ""}</span>
                </div>
            </LocalizationProvider>
            <div className="location">
                <img src={locationIcon} alt=""/>
                <div>
                    {location &&
                        <>
                            <a id="location-name" href="/muziekcentrum" target="_blank">{location.name}</a>
                            {location.address &&
                                <><br/><span id="location-address" className="location-address">{location.address}</span></>
                            }
                        </>
                    }
                    {rooms &&
                        <>
                            {/* Only label the venue here when no explicit location
                                record is set; otherwise the location block above
                                already shows the venue name and it would double up. */}
                            {!location
                                ? <><a href="/muziekcentrum" target="_blank">Muziekcentrum Soli</a><br/></>
                                : <br/>
                            }
                            <span>{displayRooms(rooms)}</span>
                        </>
                    }
                    {!location && !rooms && <span>{__('No location known', 'soli-event')}</span>}
                </div>
            </div>
        </div>);
}

export default SelectedDate;
